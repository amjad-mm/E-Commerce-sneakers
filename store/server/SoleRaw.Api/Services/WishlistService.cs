using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SoleRaw.Api.Data;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Services;

public class WishlistOperationException : Exception
{
  public int StatusCode { get; }
  public string Code { get; }
  public string Title { get; }

  public WishlistOperationException(int statusCode, string code, string title, string detail)
    : base(detail)
  {
    StatusCode = statusCode;
    Code = code;
    Title = title;
  }
}

public interface IWishlistService
{
  Task<WishlistResponseDto> GetWishlistAsync(int userId, CancellationToken cancellationToken);
  Task<WishlistResponseDto> AddItemAsync(int userId, AddWishlistItemRequestDto request, CancellationToken cancellationToken);
  Task<WishlistResponseDto> RemoveItemAsync(int userId, int productId, CancellationToken cancellationToken);
  Task<WishlistContainsDto> ContainsAsync(int userId, int productId, CancellationToken cancellationToken);
}

public class WishlistService : IWishlistService
{
  private const int MaxMutationAttempts = 3;
  private const int AppLockTimeoutMilliseconds = 15000;

  private readonly ApplicationDbContext _context;

  public WishlistService(ApplicationDbContext context)
  {
    _context = context;
  }

  public async Task<WishlistResponseDto> GetWishlistAsync(int userId, CancellationToken cancellationToken)
  {
    var wishlist = await _context.Wishlists
      .AsNoTracking()
      .Include(w => w.Items)
        .ThenInclude(i => i.Product)
          .ThenInclude(p => p.Category)
      .AsSplitQuery()
      .FirstOrDefaultAsync(w => w.UserId == userId, cancellationToken);

    return MapWishlist(wishlist);
  }

  public Task<WishlistResponseDto> AddItemAsync(
    int userId,
    AddWishlistItemRequestDto request,
    CancellationToken cancellationToken)
  {
    return ExecuteMutationAsync(userId, async db =>
    {
      var productExists = await db.Products
        .AsNoTracking()
        .AnyAsync(p => p.Id == request.ProductId, cancellationToken);

      if (!productExists)
      {
        throw ProductNotFound();
      }

      var wishlist = await LoadWishlistForMutationAsync(db, userId, cancellationToken);
      if (wishlist is null)
      {
        wishlist = new Wishlist { UserId = userId };
        db.Wishlists.Add(wishlist);
      }
      else if (wishlist.Items.Any(i => i.ProductId == request.ProductId))
      {
        return null;
      }

      wishlist.Items.Add(new WishlistItem
      {
        ProductId = request.ProductId,
        CreatedAt = DateTime.UtcNow,
        Wishlist = wishlist
      });

      return wishlist;
    }, cancellationToken);
  }

  public Task<WishlistResponseDto> RemoveItemAsync(
    int userId,
    int productId,
    CancellationToken cancellationToken)
  {
    return ExecuteMutationAsync(userId, async db =>
    {
      var wishlist = await LoadWishlistForMutationAsync(db, userId, cancellationToken);
      var item = wishlist?.Items.FirstOrDefault(i => i.ProductId == productId);
      if (wishlist is null || item is null)
      {
        return null;
      }

      wishlist.Items.Remove(item);
      db.WishlistItems.Remove(item);
      return wishlist;
    }, cancellationToken);
  }

  public async Task<WishlistContainsDto> ContainsAsync(
    int userId,
    int productId,
    CancellationToken cancellationToken)
  {
    var productExists = await _context.Products
      .AsNoTracking()
      .AnyAsync(p => p.Id == productId, cancellationToken);

    if (!productExists)
    {
      throw ProductNotFound();
    }

    var isInWishlist = await _context.WishlistItems
      .AsNoTracking()
      .AnyAsync(
        item => item.ProductId == productId && item.Wishlist.UserId == userId,
        cancellationToken);

    return new WishlistContainsDto
    {
      ProductId = productId,
      IsInWishlist = isInWishlist
    };
  }

  private async Task<WishlistResponseDto> ExecuteMutationAsync(
    int userId,
    Func<ApplicationDbContext, Task<Wishlist?>> mutation,
    CancellationToken cancellationToken)
  {
    for (var attempt = 1; attempt <= MaxMutationAttempts; attempt++)
    {
      _context.ChangeTracker.Clear();

      await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
      try
      {
        await AcquireWishlistLockAsync(userId, cancellationToken);

        var touchedWishlist = await mutation(_context);
        if (touchedWishlist is not null)
        {
          touchedWishlist.UpdatedAt = DateTime.UtcNow;
          _context.Entry(touchedWishlist).Property(w => w.UpdatedAt).IsModified = true;
          await _context.SaveChangesAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return await GetWishlistAsync(userId, cancellationToken);
      }
      catch (Exception exception) when (IsRetryable(exception) && attempt < MaxMutationAttempts)
      {
        await SafeRollbackAsync(transaction);
        _context.ChangeTracker.Clear();
      }
      catch (Exception exception) when (IsRetryable(exception))
      {
        await SafeRollbackAsync(transaction);
        _context.ChangeTracker.Clear();
        throw WishlistConflict();
      }
    }

    throw WishlistConflict();
  }

  private async Task AcquireWishlistLockAsync(int userId, CancellationToken cancellationToken)
  {
    var transaction = _context.Database.CurrentTransaction
      ?? throw new InvalidOperationException("A database transaction is required for wishlist mutation locking.");

    var connection = _context.Database.GetDbConnection();
    if (connection.State != ConnectionState.Open)
    {
      await connection.OpenAsync(cancellationToken);
    }

    await using var command = connection.CreateCommand();
    command.Transaction = transaction.GetDbTransaction();
    command.CommandText =
      "DECLARE @result int; " +
      "EXEC @result = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', " +
      "@LockOwner = 'Transaction', @LockTimeout = @timeout; " +
      "SELECT @result;";

    var resourceParameter = command.CreateParameter();
    resourceParameter.ParameterName = "@resource";
    resourceParameter.Value = $"wishlist:user:{userId}";
    command.Parameters.Add(resourceParameter);

    var timeoutParameter = command.CreateParameter();
    timeoutParameter.ParameterName = "@timeout";
    timeoutParameter.Value = AppLockTimeoutMilliseconds;
    command.Parameters.Add(timeoutParameter);

    var lockResult = await command.ExecuteScalarAsync(cancellationToken);
    if (lockResult is not int result || result < 0)
    {
      throw new WishlistOperationException(
        StatusCodes.Status409Conflict,
        "WISHLIST_BUSY",
        "Wishlist is busy",
        "Another wishlist update is still in progress. Please try again.");
    }
  }

  private static Task<Wishlist?> LoadWishlistForMutationAsync(
    ApplicationDbContext db,
    int userId,
    CancellationToken cancellationToken)
  {
    return db.Wishlists
      .Include(w => w.Items)
      .FirstOrDefaultAsync(w => w.UserId == userId, cancellationToken);
  }

  private static WishlistResponseDto MapWishlist(Wishlist? wishlist)
  {
    if (wishlist is null)
    {
      return new WishlistResponseDto();
    }

    var items = wishlist.Items
      .OrderByDescending(item => item.CreatedAt)
      .ThenByDescending(item => item.Id)
      .Select(item => new WishlistItemResponseDto
      {
        Product = MapProduct(item.Product),
        CreatedAt = item.CreatedAt
      })
      .ToList();

    return new WishlistResponseDto
    {
      Items = items,
      TotalItems = items.Count
    };
  }

  private static ProductResponseDto MapProduct(Product product)
  {
    return new ProductResponseDto
    {
      Id = product.Id,
      Name = product.Name,
      Brand = product.Brand,
      Price = product.Price,
      Image = product.Image,
      Images = product.Images,
      Description = product.Description,
      CategoryId = product.CategoryId,
      Category = product.Category?.Name ?? string.Empty,
      Tag = product.Tag,
      Sku = product.Sku,
      Weight = product.Weight,
      Colorway = product.Colorway,
      Spec = product.Spec,
      Theme = product.Theme
    };
  }

  private static bool IsRetryable(Exception exception)
  {
    if (exception is DbUpdateConcurrencyException)
    {
      return true;
    }

    if (exception is DbUpdateException { InnerException: SqlException sqlException })
    {
      return sqlException.Number is 1205 or 2601 or 2627 or 547;
    }

    return false;
  }

  private static async Task SafeRollbackAsync(IDbContextTransaction transaction)
  {
    try
    {
      await transaction.RollbackAsync();
    }
    catch
    {
      // Preserve the original failure; the transaction is disposed below.
    }
  }

  private static WishlistOperationException ProductNotFound()
  {
    return new WishlistOperationException(
      StatusCodes.Status404NotFound,
      "PRODUCT_NOT_FOUND",
      "Product not found",
      "The requested product does not exist.");
  }

  private static WishlistOperationException WishlistConflict()
  {
    return new WishlistOperationException(
      StatusCodes.Status409Conflict,
      "WISHLIST_CONFLICT",
      "Wishlist changed concurrently",
      "The wishlist was updated by another request. Please retry.");
  }
}

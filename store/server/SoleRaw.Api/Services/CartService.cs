using System.Data;
using System.Data.Common;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SoleRaw.Api.Data;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Services;

public class CartOperationException : Exception
{
  public int StatusCode { get; }
  public string Code { get; }
  public string Title { get; }

  public CartOperationException(int statusCode, string code, string title, string detail)
    : base(detail)
  {
    StatusCode = statusCode;
    Code = code;
    Title = title;
  }
}

public interface ICartService
{
  Task<CartResponseDto> GetCartAsync(int userId, CancellationToken cancellationToken);
  Task<CartResponseDto> AddItemAsync(int userId, AddCartItemRequestDto request, CancellationToken cancellationToken);
  Task<CartResponseDto> UpdateItemAsync(int userId, int productId, UpdateCartItemRequestDto request, CancellationToken cancellationToken);
  Task<CartResponseDto> RemoveItemAsync(int userId, int productId, CancellationToken cancellationToken);
  Task<CartResponseDto> ClearAsync(int userId, CancellationToken cancellationToken);
}

public class CartService : ICartService
{
  public const int MaxQuantityPerItem = 10;
  private const int MaxMutationAttempts = 3;
  private const int AppLockTimeoutMilliseconds = 15000;

  private readonly ApplicationDbContext _context;

  public CartService(ApplicationDbContext context)
  {
    _context = context;
  }

  public async Task<CartResponseDto> GetCartAsync(int userId, CancellationToken cancellationToken)
  {
    var cart = await _context.Carts
      .AsNoTracking()
      .Include(c => c.Items)
        .ThenInclude(i => i.Product)
          .ThenInclude(p => p.Category)
      .AsSplitQuery()
      .FirstOrDefaultAsync(c => c.UserId == userId, cancellationToken);

    return MapCart(cart);
  }

  public Task<CartResponseDto> AddItemAsync(
    int userId,
    AddCartItemRequestDto request,
    CancellationToken cancellationToken)
  {
    ValidateRequestedQuantity(request.Quantity);

    return ExecuteMutationAsync(userId, async db =>
    {
      var productExists = await db.Products
        .AsNoTracking()
        .AnyAsync(p => p.Id == request.ProductId, cancellationToken);

      if (!productExists)
      {
        throw ProductNotFound();
      }

      var cart = await LoadCartForMutationAsync(db, userId, cancellationToken);
      if (cart is null)
      {
        cart = new Cart { UserId = userId };
        db.Carts.Add(cart);
      }

      var existingItem = cart.Items.FirstOrDefault(i => i.ProductId == request.ProductId);
      if (existingItem is not null)
      {
        var newQuantity = existingItem.Quantity + request.Quantity;
        if (newQuantity > MaxQuantityPerItem)
        {
          throw QuantityLimitExceeded();
        }

        existingItem.Quantity = newQuantity;
      }
      else
      {
        cart.Items.Add(new CartItem
        {
          ProductId = request.ProductId,
          Quantity = request.Quantity,
          Cart = cart
        });
      }

      return cart;
    }, cancellationToken);
  }

  public Task<CartResponseDto> UpdateItemAsync(
    int userId,
    int productId,
    UpdateCartItemRequestDto request,
    CancellationToken cancellationToken)
  {
    ValidateRequestedQuantity(request.Quantity);

    return ExecuteMutationAsync(userId, async db =>
    {
      var productExists = await db.Products
        .AsNoTracking()
        .AnyAsync(p => p.Id == productId, cancellationToken);

      if (!productExists)
      {
        throw ProductNotFound();
      }

      var cart = await LoadCartForMutationAsync(db, userId, cancellationToken);
      var item = cart?.Items.FirstOrDefault(i => i.ProductId == productId);
      if (cart is null || item is null)
      {
        throw CartItemNotFound();
      }

      item.Quantity = request.Quantity;
      return cart;
    }, cancellationToken);
  }

  public Task<CartResponseDto> RemoveItemAsync(
    int userId,
    int productId,
    CancellationToken cancellationToken)
  {
    return ExecuteMutationAsync(userId, async db =>
    {
      var cart = await LoadCartForMutationAsync(db, userId, cancellationToken);
      var item = cart?.Items.FirstOrDefault(i => i.ProductId == productId);
      if (cart is null || item is null)
      {
        return null;
      }

      cart.Items.Remove(item);
      db.CartItems.Remove(item);
      return cart;
    }, cancellationToken);
  }

  public Task<CartResponseDto> ClearAsync(int userId, CancellationToken cancellationToken)
  {
    return ExecuteMutationAsync(userId, async db =>
    {
      var cart = await LoadCartForMutationAsync(db, userId, cancellationToken);
      if (cart is null || cart.Items.Count == 0)
      {
        return null;
      }

      db.CartItems.RemoveRange(cart.Items);
      cart.Items.Clear();
      return cart;
    }, cancellationToken);
  }

  private async Task<CartResponseDto> ExecuteMutationAsync(
    int userId,
    Func<ApplicationDbContext, Task<Cart?>> mutation,
    CancellationToken cancellationToken)
  {
    for (var attempt = 1; attempt <= MaxMutationAttempts; attempt++)
    {
      _context.ChangeTracker.Clear();

      await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
      try
      {
        await AcquireCartLockAsync(userId, cancellationToken);

        var touchedCart = await mutation(_context);
        if (touchedCart is not null)
        {
          // Updating the parent row keeps the row-version token involved in every
          // cart mutation, including mutations that only change CartItems.
          touchedCart.UpdatedAt = DateTime.UtcNow;
          _context.Entry(touchedCart).Property(c => c.UpdatedAt).IsModified = true;
          await _context.SaveChangesAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        return await GetCartAsync(userId, cancellationToken);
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
        throw CartConflict();
      }
    }

    throw CartConflict();
  }

  private async Task AcquireCartLockAsync(int userId, CancellationToken cancellationToken)
  {
    var transaction = _context.Database.CurrentTransaction
      ?? throw new InvalidOperationException("A database transaction is required for cart mutation locking.");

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
    resourceParameter.Value = $"cart:user:{userId}";
    command.Parameters.Add(resourceParameter);

    var timeoutParameter = command.CreateParameter();
    timeoutParameter.ParameterName = "@timeout";
    timeoutParameter.Value = AppLockTimeoutMilliseconds;
    command.Parameters.Add(timeoutParameter);

    var lockResult = await command.ExecuteScalarAsync(cancellationToken);
    if (lockResult is not int result || result < 0)
    {
      throw new CartOperationException(
        StatusCodes.Status409Conflict,
        "CART_BUSY",
        "Cart is busy",
        "Another cart update is still in progress. Please try again.");
    }
  }

  private static Task<Cart?> LoadCartForMutationAsync(
    ApplicationDbContext db,
    int userId,
    CancellationToken cancellationToken)
  {
    return db.Carts
      .Include(c => c.Items)
      .FirstOrDefaultAsync(c => c.UserId == userId, cancellationToken);
  }

  private static CartResponseDto MapCart(Cart? cart)
  {
    if (cart is null)
    {
      return new CartResponseDto();
    }

    var items = cart.Items
      .OrderBy(item => item.Id)
      .Select(item =>
      {
        var unitPrice = item.Product.Price;
        return new CartItemResponseDto
        {
          Product = MapProduct(item.Product),
          Quantity = item.Quantity,
          UnitPrice = unitPrice,
          LineTotal = unitPrice * item.Quantity
        };
      })
      .ToList();

    var subtotal = items.Sum(item => item.LineTotal);

    return new CartResponseDto
    {
      Items = items,
      TotalQuantity = items.Sum(item => item.Quantity),
      Subtotal = subtotal,
      Total = subtotal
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

  private static void ValidateRequestedQuantity(int quantity)
  {
    if (quantity < 1 || quantity > MaxQuantityPerItem)
    {
      throw new CartOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_QUANTITY",
        "Invalid quantity",
        $"Quantity must be between 1 and {MaxQuantityPerItem}.");
    }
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

  private static async Task SafeRollbackAsync(
    IDbContextTransaction transaction)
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

  private static CartOperationException ProductNotFound()
  {
    return new CartOperationException(
      StatusCodes.Status404NotFound,
      "PRODUCT_NOT_FOUND",
      "Product not found",
      "The requested product does not exist.");
  }

  private static CartOperationException CartItemNotFound()
  {
    return new CartOperationException(
      StatusCodes.Status404NotFound,
      "CART_ITEM_NOT_FOUND",
      "Cart item not found",
      "The requested product is not in the current cart.");
  }

  private static CartOperationException QuantityLimitExceeded()
  {
    return new CartOperationException(
      StatusCodes.Status409Conflict,
      "QUANTITY_LIMIT_EXCEEDED",
      "Quantity limit exceeded",
      $"A cart item cannot contain more than {MaxQuantityPerItem} units.");
  }

  private static CartOperationException CartConflict()
  {
    return new CartOperationException(
      StatusCodes.Status409Conflict,
      "CART_CONFLICT",
      "Cart changed concurrently",
      "The cart was updated by another request. Please retry.");
  }
}

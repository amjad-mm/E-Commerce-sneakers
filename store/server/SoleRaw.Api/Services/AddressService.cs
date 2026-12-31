using System.Data;
using System.Data.Common;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SoleRaw.Api.Data;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Services;

public class AddressOperationException : Exception
{
  public int StatusCode { get; }
  public string Code { get; }
  public string Title { get; }

  public AddressOperationException(int statusCode, string code, string title, string detail)
    : base(detail)
  {
    StatusCode = statusCode;
    Code = code;
    Title = title;
  }
}

public interface IAddressService
{
  Task<IReadOnlyList<CustomerAddressResponseDto>> GetAddressesAsync(int userId, CancellationToken cancellationToken);
  Task<CustomerAddressResponseDto> GetAddressAsync(int userId, int addressId, CancellationToken cancellationToken);
  Task<CustomerAddressResponseDto> CreateAsync(int userId, SaveAddressRequestDto request, CancellationToken cancellationToken);
  Task<CustomerAddressResponseDto> UpdateAsync(int userId, int addressId, SaveAddressRequestDto request, CancellationToken cancellationToken);
  Task DeleteAsync(int userId, int addressId, CancellationToken cancellationToken);
  Task<CustomerAddressResponseDto> SetDefaultAsync(int userId, int addressId, CancellationToken cancellationToken);
}

public class AddressService : IAddressService
{
  private const int MaxMutationAttempts = 3;
  private const int AppLockTimeoutMilliseconds = 15000;
  private static readonly Regex PhonePattern = new(@"^[0-9+() -]{7,20}$", RegexOptions.Compiled);
  private static readonly Regex PostalCodePattern = new(@"^[0-9]{6}$", RegexOptions.Compiled);

  private readonly ApplicationDbContext _context;

  public AddressService(ApplicationDbContext context)
  {
    _context = context;
  }

  public async Task<IReadOnlyList<CustomerAddressResponseDto>> GetAddressesAsync(
    int userId,
    CancellationToken cancellationToken)
  {
    var addresses = await _context.CustomerAddresses
      .AsNoTracking()
      .Where(address => address.UserId == userId)
      .OrderByDescending(address => address.IsDefault)
      .ThenByDescending(address => address.UpdatedAt)
      .ThenByDescending(address => address.Id)
      .ToListAsync(cancellationToken);

    return addresses.Select(MapAddress).ToList();
  }

  public async Task<CustomerAddressResponseDto> GetAddressAsync(
    int userId,
    int addressId,
    CancellationToken cancellationToken)
  {
    var address = await _context.CustomerAddresses
      .AsNoTracking()
      .FirstOrDefaultAsync(
        item => item.Id == addressId && item.UserId == userId,
        cancellationToken);

    if (address is null)
    {
      throw AddressNotFound();
    }

    return MapAddress(address);
  }

  public Task<CustomerAddressResponseDto> CreateAsync(
    int userId,
    SaveAddressRequestDto request,
    CancellationToken cancellationToken)
  {
    var normalized = NormalizeAndValidate(request);

    return ExecuteMutationAsync(userId, async db =>
    {
      var existingAddresses = await db.CustomerAddresses
        .Where(address => address.UserId == userId)
        .OrderBy(address => address.Id)
        .ToListAsync(cancellationToken);

      var makeDefault = normalized.IsDefault ||
        existingAddresses.Count == 0 ||
        !existingAddresses.Any(address => address.IsDefault);

      if (makeDefault && existingAddresses.Any(address => address.IsDefault))
      {
        foreach (var address in existingAddresses.Where(address => address.IsDefault))
        {
          address.IsDefault = false;
          address.UpdatedAt = DateTime.UtcNow;
        }

        // Clear the previous default before inserting the new one so the
        // filtered unique index is never violated inside the transaction.
        await db.SaveChangesAsync(cancellationToken);
      }

      var now = DateTime.UtcNow;
      var created = new CustomerAddress
      {
        UserId = userId,
        FullName = normalized.FullName,
        PhoneNumber = normalized.PhoneNumber,
        AddressLine1 = normalized.AddressLine1,
        AddressLine2 = normalized.AddressLine2,
        Landmark = normalized.Landmark,
        City = normalized.City,
        State = normalized.State,
        PostalCode = normalized.PostalCode,
        Country = normalized.Country,
        AddressType = normalized.AddressType,
        IsDefault = makeDefault,
        CreatedAt = now,
        UpdatedAt = now
      };

      db.CustomerAddresses.Add(created);
      return created;
    }, cancellationToken);
  }

  public Task<CustomerAddressResponseDto> UpdateAsync(
    int userId,
    int addressId,
    SaveAddressRequestDto request,
    CancellationToken cancellationToken)
  {
    var normalized = NormalizeAndValidate(request);

    return ExecuteMutationAsync(userId, async db =>
    {
      var addresses = await db.CustomerAddresses
        .Where(address => address.UserId == userId)
        .OrderBy(address => address.Id)
        .ToListAsync(cancellationToken);

      var target = addresses.FirstOrDefault(address => address.Id == addressId);
      if (target is null)
      {
        throw AddressNotFound();
      }

      var others = addresses
        .Where(address => address.Id != target.Id)
        .OrderBy(address => address.Id)
        .ToList();
      var now = DateTime.UtcNow;

      if (normalized.IsDefault)
      {
        if (others.Any(address => address.IsDefault))
        {
          foreach (var address in others.Where(address => address.IsDefault))
          {
            address.IsDefault = false;
            address.UpdatedAt = now;
          }

          await db.SaveChangesAsync(cancellationToken);
        }

        target.IsDefault = true;
      }
      else if (target.IsDefault)
      {
        if (others.Count > 0)
        {
          target.IsDefault = false;
          await db.SaveChangesAsync(cancellationToken);

          var promoted = others[0];
          promoted.IsDefault = true;
          promoted.UpdatedAt = now;
        }
        else
        {
          // A customer with addresses always keeps one default destination.
          target.IsDefault = true;
        }
      }
      else if (!others.Any(address => address.IsDefault))
      {
        target.IsDefault = true;
      }
      else
      {
        target.IsDefault = false;
      }

      ApplyNormalized(target, normalized);
      target.UpdatedAt = now;
      return target;
    }, cancellationToken);
  }

  public async Task DeleteAsync(
    int userId,
    int addressId,
    CancellationToken cancellationToken)
  {
    await ExecuteDeleteMutationAsync(userId, async db =>
    {
      var addresses = await db.CustomerAddresses
        .Where(address => address.UserId == userId)
        .OrderBy(address => address.Id)
        .ToListAsync(cancellationToken);

      var target = addresses.FirstOrDefault(address => address.Id == addressId);
      if (target is null)
      {
        throw AddressNotFound();
      }

      var remaining = addresses
        .Where(address => address.Id != target.Id)
        .OrderBy(address => address.Id)
        .ToList();
      var targetWasDefault = target.IsDefault;
      var now = DateTime.UtcNow;

      db.CustomerAddresses.Remove(target);

      if (targetWasDefault)
      {
        // Delete the default first so promoting the next address cannot violate
        // the filtered unique default index.
        await db.SaveChangesAsync(cancellationToken);
      }

      if (remaining.Count > 0 &&
          (targetWasDefault || !remaining.Any(address => address.IsDefault)))
      {
        var promoted = remaining[0];
        promoted.IsDefault = true;
        promoted.UpdatedAt = now;
      }

      return target;
    }, cancellationToken);
  }

  public Task<CustomerAddressResponseDto> SetDefaultAsync(
    int userId,
    int addressId,
    CancellationToken cancellationToken)
  {
    return ExecuteMutationAsync(userId, async db =>
    {
      var addresses = await db.CustomerAddresses
        .Where(address => address.UserId == userId)
        .OrderBy(address => address.Id)
        .ToListAsync(cancellationToken);

      var target = addresses.FirstOrDefault(address => address.Id == addressId);
      if (target is null)
      {
        throw AddressNotFound();
      }

      var now = DateTime.UtcNow;
      var otherDefaults = addresses
        .Where(address => address.Id != target.Id && address.IsDefault)
        .ToList();

      if (otherDefaults.Count > 0)
      {
        foreach (var address in otherDefaults)
        {
          address.IsDefault = false;
          address.UpdatedAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
      }

      target.IsDefault = true;
      target.UpdatedAt = now;
      return target;
    }, cancellationToken);
  }

  private async Task<CustomerAddressResponseDto> ExecuteMutationAsync(
    int userId,
    Func<ApplicationDbContext, Task<CustomerAddress>> mutation,
    CancellationToken cancellationToken)
  {
    for (var attempt = 1; attempt <= MaxMutationAttempts; attempt++)
    {
      _context.ChangeTracker.Clear();

      await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
      try
      {
        await AcquireAddressLockAsync(userId, cancellationToken);
        var target = await mutation(_context);
        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return MapAddress(target);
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
        throw AddressConflict();
      }
    }

    throw AddressConflict();
  }

  private async Task ExecuteDeleteMutationAsync(
    int userId,
    Func<ApplicationDbContext, Task<CustomerAddress>> mutation,
    CancellationToken cancellationToken)
  {
    for (var attempt = 1; attempt <= MaxMutationAttempts; attempt++)
    {
      _context.ChangeTracker.Clear();

      await using var transaction = await _context.Database.BeginTransactionAsync(cancellationToken);
      try
      {
        await AcquireAddressLockAsync(userId, cancellationToken);
        await mutation(_context);
        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return;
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
        throw AddressConflict();
      }
    }

    throw AddressConflict();
  }

  private async Task AcquireAddressLockAsync(int userId, CancellationToken cancellationToken)
  {
    var transaction = _context.Database.CurrentTransaction
      ?? throw new InvalidOperationException("A database transaction is required for address mutation locking.");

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
    resourceParameter.Value = $"address:user:{userId}";
    command.Parameters.Add(resourceParameter);

    var timeoutParameter = command.CreateParameter();
    timeoutParameter.ParameterName = "@timeout";
    timeoutParameter.Value = AppLockTimeoutMilliseconds;
    command.Parameters.Add(timeoutParameter);

    var lockResult = await command.ExecuteScalarAsync(cancellationToken);
    if (lockResult is not int result || result < 0)
    {
      throw new AddressOperationException(
        StatusCodes.Status409Conflict,
        "ADDRESS_BUSY",
        "Address book is busy",
        "Another address update is still in progress. Please try again.");
    }
  }

  private static NormalizedAddress NormalizeAndValidate(SaveAddressRequestDto request)
  {
    var fullName = request.FullName?.Trim() ?? string.Empty;
    var phoneNumber = request.PhoneNumber?.Trim() ?? string.Empty;
    var addressLine1 = request.AddressLine1?.Trim() ?? string.Empty;
    var addressLine2 = NormalizeOptional(request.AddressLine2);
    var landmark = NormalizeOptional(request.Landmark);
    var city = request.City?.Trim() ?? string.Empty;
    var state = request.State?.Trim() ?? string.Empty;
    var postalCode = request.PostalCode?.Trim() ?? string.Empty;
    var country = request.Country?.Trim() ?? string.Empty;
    var typeValue = request.AddressType?.Trim() ?? string.Empty;

    if (fullName.Length is < 2 or > 120 ||
        !PhonePattern.IsMatch(phoneNumber) ||
        addressLine1.Length is < 5 or > 200 ||
        addressLine2?.Length > 200 ||
        landmark?.Length > 200 ||
        city.Length is < 2 or > 60 ||
        state.Length is < 2 or > 60 ||
        !PostalCodePattern.IsMatch(postalCode) ||
        country.Length is < 2 or > 80 ||
        !Enum.TryParse<AddressType>(typeValue, ignoreCase: true, out var addressType))
    {
      throw new AddressOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_ADDRESS",
        "Invalid address",
        "Please check the address fields and try again.");
    }

    return new NormalizedAddress(
      fullName,
      phoneNumber,
      addressLine1,
      addressLine2,
      landmark,
      city,
      state,
      postalCode,
      country,
      addressType,
      request.IsDefault);
  }

  private static string? NormalizeOptional(string? value)
  {
    return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
  }

  private static void ApplyNormalized(CustomerAddress target, NormalizedAddress normalized)
  {
    target.FullName = normalized.FullName;
    target.PhoneNumber = normalized.PhoneNumber;
    target.AddressLine1 = normalized.AddressLine1;
    target.AddressLine2 = normalized.AddressLine2;
    target.Landmark = normalized.Landmark;
    target.City = normalized.City;
    target.State = normalized.State;
    target.PostalCode = normalized.PostalCode;
    target.Country = normalized.Country;
    target.AddressType = normalized.AddressType;
  }

  private static CustomerAddressResponseDto MapAddress(CustomerAddress address)
  {
    return new CustomerAddressResponseDto
    {
      Id = address.Id,
      FullName = address.FullName,
      PhoneNumber = address.PhoneNumber,
      AddressLine1 = address.AddressLine1,
      AddressLine2 = address.AddressLine2,
      Landmark = address.Landmark,
      City = address.City,
      State = address.State,
      PostalCode = address.PostalCode,
      Country = address.Country,
      AddressType = address.AddressType.ToString(),
      IsDefault = address.IsDefault,
      CreatedAt = address.CreatedAt,
      UpdatedAt = address.UpdatedAt
    };
  }

  private static bool IsRetryable(Exception exception)
  {
    if (exception is DbUpdateConcurrencyException)
    {
      return true;
    }

    if (exception is SqlException directSqlException)
    {
      return directSqlException.Number is 1205 or 2601 or 2627 or 547;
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

  private static AddressOperationException AddressNotFound()
  {
    return new AddressOperationException(
      StatusCodes.Status404NotFound,
      "ADDRESS_NOT_FOUND",
      "Address not found",
      "The requested address does not exist for the current customer.");
  }

  private static AddressOperationException AddressConflict()
  {
    return new AddressOperationException(
      StatusCodes.Status409Conflict,
      "ADDRESS_CONFLICT",
      "Address changed concurrently",
      "The address book was updated by another request. Please retry.");
  }

  private sealed record NormalizedAddress(
    string FullName,
    string PhoneNumber,
    string AddressLine1,
    string? AddressLine2,
    string? Landmark,
    string City,
    string State,
    string PostalCode,
    string Country,
    AddressType AddressType,
    bool IsDefault);
}

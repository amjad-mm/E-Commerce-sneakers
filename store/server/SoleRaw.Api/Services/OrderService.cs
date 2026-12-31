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

public class OrderOperationException : Exception
{
  public int StatusCode { get; }
  public string Code { get; }
  public string Title { get; }

  public OrderOperationException(int statusCode, string code, string title, string detail)
    : base(detail)
  {
    StatusCode = statusCode;
    Code = code;
    Title = title;
  }
}

public interface IOrderService
{
  Task<OrderResponseDto> CreateOrderAsync(
    int userId,
    string? userEmail,
    CreateOrderRequestDto request,
    string? idempotencyKey,
    CancellationToken cancellationToken);

  Task<PagedOrdersResponseDto> GetOrdersAsync(
    int userId,
    string? userEmail,
    int page,
    int pageSize,
    CancellationToken cancellationToken);

  Task<OrderResponseDto> GetOrderAsync(
    int userId,
    string? userEmail,
    string orderId,
    CancellationToken cancellationToken);
}

public class OrderService : IOrderService
{
  private const decimal StandardShippingFee = 250m;
  private const decimal FreeShippingThreshold = 10000m;
  private const int MaxMutationAttempts = 3;
  private const int AppLockTimeoutMilliseconds = 15000;
  private const int MaxPageNumber = 100000;
  private const int MaxPageSize = 50;

  private static readonly Regex PhonePattern = new(@"^[0-9+() -]{7,20}$", RegexOptions.Compiled);
  private static readonly Regex PostalCodePattern = new(@"^[0-9]{6}$", RegexOptions.Compiled);
  private static readonly Regex IdempotencyKeyPattern =
    new(@"^[A-Za-z0-9._:-]{8,100}$", RegexOptions.Compiled);
  private static readonly HashSet<string> AllowedPaymentMethods = new(StringComparer.OrdinalIgnoreCase)
  {
    "upi",
    "card",
    "cash-on-delivery",
    "online-payment"
  };

  private readonly ApplicationDbContext _context;

  public OrderService(ApplicationDbContext context)
  {
    _context = context;
  }

  public async Task<OrderResponseDto> CreateOrderAsync(
    int userId,
    string? userEmail,
    CreateOrderRequestDto request,
    string? idempotencyKey,
    CancellationToken cancellationToken)
  {
    var paymentMethod = NormalizePaymentMethod(request.PaymentMethod);
    var normalizedIdempotencyKey = NormalizeIdempotencyKey(
      string.IsNullOrWhiteSpace(idempotencyKey) ? request.IdempotencyKey : idempotencyKey);

    for (var attempt = 1; attempt <= MaxMutationAttempts; attempt++)
    {
      _context.ChangeTracker.Clear();

      await using var transaction = await _context.Database.BeginTransactionAsync(
        IsolationLevel.ReadCommitted,
        cancellationToken);

      try
      {
        // Serialize with cart mutations and other checkouts for this customer.
        await AcquireCartLockAsync(userId, cancellationToken);

        if (normalizedIdempotencyKey is not null)
        {
          var existingOrder = await _context.Orders
            .AsNoTracking()
            .Include(order => order.Items)
            .AsSplitQuery()
            .FirstOrDefaultAsync(
              order => order.UserId == userId && order.IdempotencyKey == normalizedIdempotencyKey,
              cancellationToken);

          if (existingOrder is not null)
          {
            await transaction.CommitAsync(cancellationToken);
            return MapOrder(existingOrder, userEmail);
          }
        }

        var address = await ResolveVerifiedAddressAsync(userId, request, cancellationToken);

        var cart = await _context.Carts
          .Include(item => item.Items)
            .ThenInclude(item => item.Product)
          .AsSplitQuery()
          .FirstOrDefaultAsync(item => item.UserId == userId, cancellationToken);

        if (cart is null || cart.Items.Count == 0)
        {
          throw new OrderOperationException(
            StatusCodes.Status400BadRequest,
            "CART_EMPTY",
            "Cart is empty",
            "Add at least one item to your cart before placing an order.");
        }

        var now = DateTime.UtcNow;
        var order = new Order
        {
          OrderNumber = GenerateOrderNumber(now),
          UserId = userId,
          OrderDate = now,
          Status = OrderStatuses.Placed,
          PaymentMethod = paymentMethod,
          PaymentStatus = OrderPaymentStatuses.Pending,
          RecipientName = address.FullName,
          PhoneNumber = address.PhoneNumber,
          AddressLine1 = address.AddressLine1,
          AddressLine2 = address.AddressLine2,
          Landmark = address.Landmark,
          City = address.City,
          State = address.State,
          PostalCode = address.PostalCode,
          Country = address.Country,
          IdempotencyKey = normalizedIdempotencyKey
        };

        foreach (var item in cart.Items.OrderBy(item => item.Id))
        {
          if (item.Product is null ||
              item.Quantity < 1 ||
              item.Quantity > CartService.MaxQuantityPerItem ||
              item.Product.Price < 0)
          {
            throw new OrderOperationException(
              StatusCodes.Status409Conflict,
              "CART_CHANGED",
              "Cart changed",
              "One or more cart items are no longer valid. Please review your bag and retry.");
          }

          var unitPrice = item.Product.Price;
          var lineTotal = unitPrice * item.Quantity;

          order.Items.Add(new OrderItem
          {
            ProductId = item.Product.Id,
            ProductName = item.Product.Name,
            ProductBrand = item.Product.Brand,
            Sku = item.Product.Sku,
            Image = item.Product.Image,
            UnitPrice = unitPrice,
            Quantity = item.Quantity,
            LineTotal = lineTotal
          });
        }

        order.Subtotal = order.Items.Sum(item => item.LineTotal);
        order.ShippingCharge = order.Subtotal >= FreeShippingThreshold ? 0m : StandardShippingFee;
        order.TotalAmount = order.Subtotal + order.ShippingCharge;

        _context.Orders.Add(order);

        // Clear the cart in the same transaction as order persistence. If the
        // order insert or commit fails, the cart removal rolls back as well.
        _context.CartItems.RemoveRange(cart.Items);
        cart.Items.Clear();
        cart.UpdatedAt = now;

        await _context.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);

        return MapOrder(order, userEmail);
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
        throw OrderConflict();
      }
    }

    throw OrderConflict();
  }

  public async Task<PagedOrdersResponseDto> GetOrdersAsync(
    int userId,
    string? userEmail,
    int page,
    int pageSize,
    CancellationToken cancellationToken)
  {
    if (page < 1 || page > MaxPageNumber || pageSize < 1 || pageSize > MaxPageSize)
    {
      throw InvalidPagination();
    }

    var query = _context.Orders
      .AsNoTracking()
      .Where(order => order.UserId == userId);

    var totalCount = await query.CountAsync(cancellationToken);
    var totalPages = totalCount == 0
      ? 0
      : (int)Math.Ceiling((double)totalCount / pageSize);

    var orders = await query
      .OrderByDescending(order => order.OrderDate)
      .ThenByDescending(order => order.Id)
      .Skip((page - 1) * pageSize)
      .Take(pageSize)
      .Include(order => order.Items)
      .AsSplitQuery()
      .ToListAsync(cancellationToken);

    return new PagedOrdersResponseDto
    {
      Items = orders.Select(order => MapOrder(order, userEmail)).ToList(),
      Page = page,
      PageSize = pageSize,
      TotalCount = totalCount,
      TotalPages = totalPages,
      HasPreviousPage = page > 1,
      HasNextPage = page < totalPages
    };
  }

  public async Task<OrderResponseDto> GetOrderAsync(
    int userId,
    string? userEmail,
    string orderId,
    CancellationToken cancellationToken)
  {
    if (string.IsNullOrWhiteSpace(orderId) || orderId.Length > 40)
    {
      throw OrderNotFound();
    }

    var normalizedOrderId = orderId.Trim();
    var order = await _context.Orders
      .AsNoTracking()
      .Where(item => item.UserId == userId && item.OrderNumber == normalizedOrderId)
      .Include(item => item.Items)
      .AsSplitQuery()
      .FirstOrDefaultAsync(cancellationToken);

    if (order is null)
    {
      throw OrderNotFound();
    }

    return MapOrder(order, userEmail);
  }

  private async Task<VerifiedAddress> ResolveVerifiedAddressAsync(
    int userId,
    CreateOrderRequestDto request,
    CancellationToken cancellationToken)
  {
    var hasAddressId = request.AddressId.HasValue;
    var hasManualAddress = request.ManualAddress is not null;

    if (hasAddressId && hasManualAddress)
    {
      throw new OrderOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_ORDER_REQUEST",
        "Invalid order request",
        "Provide either a saved address or a manual delivery address, not both.");
    }

    if (hasAddressId)
    {
      var savedAddress = await _context.CustomerAddresses
        .AsNoTracking()
        .FirstOrDefaultAsync(
          address => address.Id == request.AddressId!.Value && address.UserId == userId,
          cancellationToken);

      if (savedAddress is null)
      {
        throw new OrderOperationException(
          StatusCodes.Status404NotFound,
          "ADDRESS_NOT_FOUND",
          "Address not found",
          "The selected delivery address does not belong to the current customer.");
      }

      return new VerifiedAddress(
        savedAddress.FullName,
        savedAddress.PhoneNumber,
        savedAddress.AddressLine1,
        savedAddress.AddressLine2,
        savedAddress.Landmark,
        savedAddress.City,
        savedAddress.State,
        savedAddress.PostalCode,
        savedAddress.Country);
    }

    if (!hasManualAddress)
    {
      throw new OrderOperationException(
        StatusCodes.Status400BadRequest,
        "ADDRESS_REQUIRED",
        "Delivery address required",
        "Select a saved address or provide a valid delivery address.");
    }

    return NormalizeManualAddress(request.ManualAddress!);
  }

  private static VerifiedAddress NormalizeManualAddress(ManualOrderAddressDto manual)
  {
    var fullName = manual.FullName?.Trim() ?? string.Empty;
    var phoneNumber = manual.PhoneNumber?.Trim() ?? string.Empty;
    var addressLine1 = manual.AddressLine1?.Trim() ?? string.Empty;
    var addressLine2 = NormalizeOptional(manual.AddressLine2);
    var landmark = NormalizeOptional(manual.Landmark);
    var city = manual.City?.Trim() ?? string.Empty;
    var state = manual.State?.Trim() ?? string.Empty;
    var postalCode = manual.PostalCode?.Trim() ?? string.Empty;
    var country = manual.Country?.Trim() ?? string.Empty;

    if (fullName.Length is < 2 or > 120 ||
        !PhonePattern.IsMatch(phoneNumber) ||
        addressLine1.Length is < 5 or > 200 ||
        addressLine2?.Length > 200 ||
        landmark?.Length > 200 ||
        city.Length is < 2 or > 60 ||
        state.Length is < 2 or > 60 ||
        !PostalCodePattern.IsMatch(postalCode) ||
        country.Length is < 2 or > 80)
    {
      throw new OrderOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_ADDRESS",
        "Invalid address",
        "Please check the delivery address fields and try again.");
    }

    return new VerifiedAddress(
      fullName,
      phoneNumber,
      addressLine1,
      addressLine2,
      landmark,
      city,
      state,
      postalCode,
      country);
  }

  private static string NormalizePaymentMethod(string? paymentMethod)
  {
    var normalized = paymentMethod?.Trim().ToLowerInvariant() ?? string.Empty;
    if (!AllowedPaymentMethods.Contains(normalized))
    {
      throw new OrderOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_PAYMENT_METHOD",
        "Invalid payment method",
        "Select a supported payment method.");
    }

    return normalized;
  }

  private static string? NormalizeIdempotencyKey(string? value)
  {
    if (string.IsNullOrWhiteSpace(value))
    {
      return null;
    }

    var normalized = value.Trim();
    if (!IdempotencyKeyPattern.IsMatch(normalized))
    {
      throw new OrderOperationException(
        StatusCodes.Status400BadRequest,
        "INVALID_IDEMPOTENCY_KEY",
        "Invalid idempotency key",
        "The idempotency key must be 8 to 100 characters using letters, numbers, '.', '_', ':' or '-'.");
    }

    return normalized;
  }

  private async Task AcquireCartLockAsync(int userId, CancellationToken cancellationToken)
  {
    var transaction = _context.Database.CurrentTransaction
      ?? throw new InvalidOperationException("A database transaction is required for checkout locking.");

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
      throw new OrderOperationException(
        StatusCodes.Status409Conflict,
        "ORDER_BUSY",
        "Checkout is busy",
        "Another checkout or bag update is still in progress. Please try again.");
    }
  }

  private static OrderResponseDto MapOrder(Order order, string? userEmail)
  {
    return new OrderResponseDto
    {
      Id = order.OrderNumber,
      OrderNumber = order.OrderNumber,
      UserEmail = userEmail ?? string.Empty,
      CustomerName = order.RecipientName,
      Phone = order.PhoneNumber,
      DeliveryAddress = FormatDeliveryAddress(order),
      City = order.City,
      State = order.State,
      Pincode = order.PostalCode,
      Items = order.Items
        .OrderBy(item => item.Id)
        .Select(MapOrderItem)
        .ToList(),
      Subtotal = order.Subtotal,
      ShippingCharge = order.ShippingCharge,
      Total = order.TotalAmount,
      PaymentMethod = order.PaymentMethod,
      PaymentStatus = order.PaymentStatus,
      Status = order.Status,
      CreatedAt = order.OrderDate
    };
  }

  private static OrderItemResponseDto MapOrderItem(OrderItem item)
  {
    var image = item.Image ?? string.Empty;
    return new OrderItemResponseDto
    {
      Id = item.Id,
      Product = new ProductResponseDto
      {
        Id = item.ProductId ?? 0,
        Name = item.ProductName,
        Brand = item.ProductBrand,
        Price = item.UnitPrice,
        Image = image,
        Images = string.IsNullOrWhiteSpace(image) ? [] : [image],
        Sku = item.Sku
      },
      ProductId = item.ProductId,
      ProductName = item.ProductName,
      Brand = item.ProductBrand,
      Sku = item.Sku,
      Image = image,
      UnitPrice = item.UnitPrice,
      Quantity = item.Quantity,
      LineTotal = item.LineTotal
    };
  }

  private static string FormatDeliveryAddress(Order address)
  {
    var street = address.AddressLine1;
    if (!string.IsNullOrWhiteSpace(address.AddressLine2))
    {
      street += $", {address.AddressLine2}";
    }

    if (!string.IsNullOrWhiteSpace(address.Landmark))
    {
      street += $" (Near {address.Landmark})";
    }

    return $"{street}, {address.City}, {address.State} - {address.PostalCode}, {address.Country}";
  }

  private static string FormatDeliveryAddress(VerifiedAddress address)
  {
    var street = address.AddressLine1;
    if (!string.IsNullOrWhiteSpace(address.AddressLine2))
    {
      street += $", {address.AddressLine2}";
    }

    if (!string.IsNullOrWhiteSpace(address.Landmark))
    {
      street += $" (Near {address.Landmark})";
    }

    return $"{street}, {address.City}, {address.State} - {address.PostalCode}, {address.Country}";
  }

  private static string? NormalizeOptional(string? value)
  {
    return string.IsNullOrWhiteSpace(value) ? null : value.Trim();
  }

  private static string GenerateOrderNumber(DateTime timestamp)
  {
    return $"ORD-{timestamp:yyyyMMddHHmmss}-{Guid.NewGuid().ToString("N")[..8].ToUpperInvariant()}";
  }

  private static bool IsRetryable(Exception exception)
  {
    if (exception is DbUpdateConcurrencyException)
    {
      return true;
    }

    if (exception is SqlException directSqlException)
    {
      return directSqlException.Number is 1205 or 2601 or 2627;
    }

    if (exception is DbUpdateException { InnerException: SqlException sqlException })
    {
      return sqlException.Number is 1205 or 2601 or 2627;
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

  private static OrderOperationException InvalidPagination()
  {
    return new OrderOperationException(
      StatusCodes.Status400BadRequest,
      "INVALID_PAGINATION",
      "Invalid pagination",
      $"Page must be between 1 and {MaxPageNumber} and pageSize between 1 and {MaxPageSize}.");
  }

  private static OrderOperationException OrderNotFound()
  {
    return new OrderOperationException(
      StatusCodes.Status404NotFound,
      "ORDER_NOT_FOUND",
      "Order not found",
      "The requested order does not exist for the current customer.");
  }

  private static OrderOperationException OrderConflict()
  {
    return new OrderOperationException(
      StatusCodes.Status409Conflict,
      "ORDER_CONFLICT",
      "Order could not be placed",
      "The order was updated concurrently. Please retry.");
  }

  private sealed record VerifiedAddress(
    string FullName,
    string PhoneNumber,
    string AddressLine1,
    string? AddressLine2,
    string? Landmark,
    string City,
    string State,
    string PostalCode,
    string Country);
}

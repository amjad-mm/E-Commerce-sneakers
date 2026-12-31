namespace SoleRaw.Api.Models;

public class Order
{
  public int Id { get; set; }

  public string OrderNumber { get; set; } = string.Empty;

  public int UserId { get; set; }
  public ApplicationUser User { get; set; } = null!;

  public DateTime OrderDate { get; set; } = DateTime.UtcNow;
  public string Status { get; set; } = OrderStatuses.Placed;
  public string PaymentMethod { get; set; } = string.Empty;
  public string PaymentStatus { get; set; } = OrderPaymentStatuses.Pending;

  public decimal Subtotal { get; set; }
  public decimal ShippingCharge { get; set; }
  public decimal TotalAmount { get; set; }

  // Delivery address snapshot. Kept on the order so later address edits or
  // deletions cannot change historical order records.
  public string RecipientName { get; set; } = string.Empty;
  public string PhoneNumber { get; set; } = string.Empty;
  public string AddressLine1 { get; set; } = string.Empty;
  public string? AddressLine2 { get; set; }
  public string? Landmark { get; set; }
  public string City { get; set; } = string.Empty;
  public string State { get; set; } = string.Empty;
  public string PostalCode { get; set; } = string.Empty;
  public string Country { get; set; } = string.Empty;

  public string? IdempotencyKey { get; set; }

  public ICollection<OrderItem> Items { get; set; } = new List<OrderItem>();
}

public static class OrderStatuses
{
  public const string Placed = "placed";
  public const string Processing = "processing";
  public const string Shipped = "shipped";
  public const string Delivered = "delivered";
  public const string Cancelled = "cancelled";
}

public static class OrderPaymentStatuses
{
  public const string Pending = "pending";
  public const string Paid = "paid";
  public const string Failed = "failed";
  public const string Refunded = "refunded";
}

namespace SoleRaw.Api.DTOs;

public class OrderResponseDto
{
  public string Id { get; set; } = string.Empty;
  public string OrderNumber { get; set; } = string.Empty;
  public string UserEmail { get; set; } = string.Empty;
  public string CustomerName { get; set; } = string.Empty;
  public string Phone { get; set; } = string.Empty;
  public string DeliveryAddress { get; set; } = string.Empty;
  public string City { get; set; } = string.Empty;
  public string State { get; set; } = string.Empty;
  public string Pincode { get; set; } = string.Empty;
  public IReadOnlyList<OrderItemResponseDto> Items { get; set; } = [];
  public decimal Subtotal { get; set; }
  public decimal ShippingCharge { get; set; }
  public decimal Total { get; set; }
  public string PaymentMethod { get; set; } = string.Empty;
  public string PaymentStatus { get; set; } = string.Empty;
  public string Status { get; set; } = "placed";
  public DateTime CreatedAt { get; set; }
}

public class OrderItemResponseDto
{
  public int Id { get; set; }

  // Product is retained as a compatibility view for existing order screens.
  public ProductResponseDto Product { get; set; } = new();

  public int? ProductId { get; set; }
  public string ProductName { get; set; } = string.Empty;
  public string Brand { get; set; } = string.Empty;
  public string Sku { get; set; } = string.Empty;
  public string Image { get; set; } = string.Empty;
  public decimal UnitPrice { get; set; }
  public int Quantity { get; set; }
  public decimal LineTotal { get; set; }
}

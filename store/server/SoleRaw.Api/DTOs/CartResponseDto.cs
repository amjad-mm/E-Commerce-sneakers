namespace SoleRaw.Api.DTOs;

public class CartResponseDto
{
  public IReadOnlyList<CartItemResponseDto> Items { get; set; } = [];
  public int TotalQuantity { get; set; }
  public decimal Subtotal { get; set; }
  public decimal Total { get; set; }
}

public class CartItemResponseDto
{
  public ProductResponseDto Product { get; set; } = new();
  public int Quantity { get; set; }
  public decimal UnitPrice { get; set; }
  public decimal LineTotal { get; set; }
}

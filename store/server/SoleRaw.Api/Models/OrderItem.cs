namespace SoleRaw.Api.Models;

public class OrderItem
{
  public int Id { get; set; }

  public int OrderId { get; set; }
  public Order Order { get; set; } = null!;

  public int? ProductId { get; set; }
  public Product? Product { get; set; }

  // Product snapshots captured at order time.
  public string ProductName { get; set; } = string.Empty;
  public string ProductBrand { get; set; } = string.Empty;
  public string Sku { get; set; } = string.Empty;
  public string Image { get; set; } = string.Empty;

  public decimal UnitPrice { get; set; }
  public int Quantity { get; set; }
  public decimal LineTotal { get; set; }
}

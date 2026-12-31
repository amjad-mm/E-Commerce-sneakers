namespace SoleRaw.Api.Models;

public class Product
{
  public int Id { get; set; }

  // Basic product information
  public string Name { get; set; } = string.Empty;
  public string Brand { get; set; } = string.Empty;
  public decimal Price { get; set; }

  // Product images
  public string Image { get; set; } = string.Empty;
  public string[] Images { get; set; } = [];

  // Product details
  public string Description { get; set; } = string.Empty;
  public string Tag { get; set; } = string.Empty;
  public string Sku { get; set; } = string.Empty;
  public string Weight { get; set; } = string.Empty;
  public string Colorway { get; set; } = string.Empty;
  public string Spec { get; set; } = string.Empty;
  public string Theme { get; set; } = "lime";

  // Category relationship
  public int? CategoryId { get; set; }
  public Category? Category { get; set; }

  public ICollection<CartItem> CartItems { get; set; } = new List<CartItem>();
  public ICollection<WishlistItem> WishlistItems { get; set; } = new List<WishlistItem>();
}

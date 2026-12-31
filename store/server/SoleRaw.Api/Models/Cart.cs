namespace SoleRaw.Api.Models;

public class Cart
{
  public int Id { get; set; }

  public int UserId { get; set; }
  public ApplicationUser User { get; set; } = null!;

  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;

  public byte[] RowVersion { get; set; } = [];

  public ICollection<CartItem> Items { get; set; } = new List<CartItem>();
}

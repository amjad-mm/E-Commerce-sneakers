using Microsoft.AspNetCore.Identity;

namespace SoleRaw.Api.Models;

public class ApplicationUser : IdentityUser<int>
{
  public string Name { get; set; } = string.Empty;
  public bool IsBlocked { get; set; }
  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

  public Cart? Cart { get; set; }
  public Wishlist? Wishlist { get; set; }
  public ICollection<CustomerAddress> Addresses { get; set; } = new List<CustomerAddress>();
  public ICollection<Order> Orders { get; set; } = new List<Order>();
}

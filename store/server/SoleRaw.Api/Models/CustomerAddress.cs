namespace SoleRaw.Api.Models;

public class CustomerAddress
{
  public int Id { get; set; }

  public int UserId { get; set; }
  public ApplicationUser User { get; set; } = null!;

  public string FullName { get; set; } = string.Empty;
  public string PhoneNumber { get; set; } = string.Empty;
  public string AddressLine1 { get; set; } = string.Empty;
  public string? AddressLine2 { get; set; }
  public string? Landmark { get; set; }
  public string City { get; set; } = string.Empty;
  public string State { get; set; } = string.Empty;
  public string PostalCode { get; set; } = string.Empty;
  public string Country { get; set; } = "India";
  public AddressType AddressType { get; set; } = AddressType.Home;
  public bool IsDefault { get; set; }

  public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
  public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
}

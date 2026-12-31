using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class ManualOrderAddressDto
{
  [Required]
  [StringLength(120, MinimumLength = 2)]
  public string FullName { get; set; } = string.Empty;

  [Required]
  [RegularExpression(@"^[0-9+() -]{7,20}$", ErrorMessage = "Phone number must contain 7 to 20 valid phone characters.")]
  public string PhoneNumber { get; set; } = string.Empty;

  [Required]
  [StringLength(200, MinimumLength = 5)]
  public string AddressLine1 { get; set; } = string.Empty;

  [StringLength(200)]
  public string? AddressLine2 { get; set; }

  [StringLength(200)]
  public string? Landmark { get; set; }

  [Required]
  [StringLength(60, MinimumLength = 2)]
  public string City { get; set; } = string.Empty;

  [Required]
  [StringLength(60, MinimumLength = 2)]
  public string State { get; set; } = string.Empty;

  [Required]
  [RegularExpression(@"^[0-9]{6}$", ErrorMessage = "Postal code must be exactly 6 digits.")]
  public string PostalCode { get; set; } = string.Empty;

  [Required]
  [StringLength(80, MinimumLength = 2)]
  public string Country { get; set; } = "India";
}

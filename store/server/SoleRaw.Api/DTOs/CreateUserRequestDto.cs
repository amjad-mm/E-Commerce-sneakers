using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class CreateUserRequestDto
{
  [Required]
  [StringLength(120, MinimumLength = 2)]
  public string Name { get; set; } = string.Empty;

  [Required]
  [EmailAddress]
  [StringLength(256)]
  public string Email { get; set; } = string.Empty;

  [Phone]
  [StringLength(30)]
  public string? Phone { get; set; }

  [Required]
  [RegularExpression("^(customer|admin)$", ErrorMessage = "Role must be 'customer' or 'admin'.")]
  public string Role { get; set; } = string.Empty;

  [Required]
  [StringLength(128, MinimumLength = 8)]
  public string Password { get; set; } = string.Empty;
}

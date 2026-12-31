using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class UpdateProfileRequestDto
{
  [Required]
  [StringLength(120, MinimumLength = 2)]
  public string Name { get; set; } = string.Empty;

  [Phone]
  [StringLength(30)]
  public string? PhoneNumber { get; set; }
}

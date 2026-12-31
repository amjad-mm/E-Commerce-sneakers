using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class ChangePasswordRequestDto
{
  [Required]
  [StringLength(128, MinimumLength = 1)]
  public string CurrentPassword { get; set; } = string.Empty;

  [Required]
  [StringLength(128, MinimumLength = 8)]
  public string NewPassword { get; set; } = string.Empty;
}

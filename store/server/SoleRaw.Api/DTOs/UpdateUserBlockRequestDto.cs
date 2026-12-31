using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class UpdateUserBlockRequestDto
{
  [Required]
  public bool? IsBlocked { get; set; }
}

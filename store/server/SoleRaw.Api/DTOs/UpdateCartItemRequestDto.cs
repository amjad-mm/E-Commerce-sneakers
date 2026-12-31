using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class UpdateCartItemRequestDto
{
  [Range(1, 10)]
  public int Quantity { get; set; }
}

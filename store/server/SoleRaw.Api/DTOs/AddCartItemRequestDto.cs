using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class AddCartItemRequestDto
{
  [Range(1, int.MaxValue)]
  public int ProductId { get; set; }

  [Range(1, 10)]
  public int Quantity { get; set; } = 1;
}

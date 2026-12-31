using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class AddWishlistItemRequestDto
{
  [Range(1, int.MaxValue)]
  public int ProductId { get; set; }
}

namespace SoleRaw.Api.DTOs;

public class WishlistResponseDto
{
  public IReadOnlyList<WishlistItemResponseDto> Items { get; set; } = [];
  public int TotalItems { get; set; }
}

public class WishlistItemResponseDto
{
  public ProductResponseDto Product { get; set; } = new();
  public DateTime CreatedAt { get; set; }
}

public class WishlistContainsDto
{
  public int ProductId { get; set; }
  public bool IsInWishlist { get; set; }
}

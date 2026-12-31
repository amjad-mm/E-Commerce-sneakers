using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class CreateProductDto
{
  [Required]
  [StringLength(100)]
  public string Name { get; set; } = string.Empty;

  [Required]
  [StringLength(50)]
  public string Brand { get; set; } = string.Empty;

  [Range(1, 1000000)]
  public decimal Price { get; set; }

  public string Image { get; set; } = string.Empty;
  public string[] Images { get; set; } = [];

  public string Description { get; set; } = string.Empty;

  public int? CategoryId { get; set; }

  public string Tag { get; set; } = string.Empty;
  public string Sku { get; set; } = string.Empty;
  public string Weight { get; set; } = string.Empty;
  public string Colorway { get; set; } = string.Empty;
  public string Spec { get; set; } = string.Empty;
  public string Theme { get; set; } = "lime";
}

using System.ComponentModel.DataAnnotations;

namespace SoleRaw.Api.DTOs;

public class CreateOrderRequestDto
{
  [Range(1, int.MaxValue)]
  public int? AddressId { get; set; }

  public ManualOrderAddressDto? ManualAddress { get; set; }

  [Required]
  [RegularExpression(@"^(upi|card|cash-on-delivery|online-payment)$", ErrorMessage = "Unsupported payment method.")]
  public string PaymentMethod { get; set; } = string.Empty;

  [StringLength(100, MinimumLength = 8)]
  public string? IdempotencyKey { get; set; }
}

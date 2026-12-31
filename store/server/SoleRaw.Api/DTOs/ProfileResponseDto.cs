namespace SoleRaw.Api.DTOs;

public class ProfileResponseDto
{
  public int Id { get; set; }
  public string Name { get; set; } = string.Empty;
  public string Email { get; set; } = string.Empty;
  public string? PhoneNumber { get; set; }
  public DateTime CreatedAt { get; set; }
}

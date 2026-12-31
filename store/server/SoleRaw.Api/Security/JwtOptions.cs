namespace SoleRaw.Api.Security;

public class JwtOptions
{
  public const string SectionName = "Jwt";

  public string Issuer { get; set; } = string.Empty;
  public string Audience { get; set; } = string.Empty;
  public int AccessTokenMinutes { get; set; } = 60;
  public string SigningKey { get; set; } = string.Empty;
}

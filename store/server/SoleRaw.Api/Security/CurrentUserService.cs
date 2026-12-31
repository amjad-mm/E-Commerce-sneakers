using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;

namespace SoleRaw.Api.Security;

public interface ICurrentUserService
{
  bool IsAuthenticated { get; }
  int? UserId { get; }
  string? Email { get; }
  int GetRequiredUserId();
}

public class CurrentUserService : ICurrentUserService
{
  private readonly IHttpContextAccessor _httpContextAccessor;

  public CurrentUserService(IHttpContextAccessor httpContextAccessor)
  {
    _httpContextAccessor = httpContextAccessor;
  }

  private ClaimsPrincipal? Principal => _httpContextAccessor.HttpContext?.User;

  public bool IsAuthenticated => Principal?.Identity?.IsAuthenticated == true;

  public int? UserId
  {
    get
    {
      var subject = Principal?.FindFirstValue(JwtRegisteredClaimNames.Sub);
      return int.TryParse(subject, NumberStyles.Integer, CultureInfo.InvariantCulture, out var userId)
        ? userId
        : null;
    }
  }

  public string? Email => Principal?.FindFirstValue(AuthClaimTypes.Email);

  public int GetRequiredUserId()
  {
    return UserId ?? throw new UnauthorizedAccessException("An authenticated customer identity is required.");
  }
}

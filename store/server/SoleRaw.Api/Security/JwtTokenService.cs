using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Security;

public record IssuedAccessToken(string AccessToken, DateTime ExpiresAt);

public interface IJwtTokenService
{
  Task<IssuedAccessToken> CreateAccessTokenAsync(ApplicationUser user);
}

public class JwtTokenService : IJwtTokenService
{
  private readonly UserManager<ApplicationUser> _userManager;
  private readonly JwtOptions _options;

  public JwtTokenService(UserManager<ApplicationUser> userManager, IOptions<JwtOptions> options)
  {
    _userManager = userManager;
    _options = options.Value;
  }

  public async Task<IssuedAccessToken> CreateAccessTokenAsync(ApplicationUser user)
  {
    var roles = await _userManager.GetRolesAsync(user);
    var securityStamp = await _userManager.GetSecurityStampAsync(user);
    var issuedAt = DateTime.UtcNow;
    var expiresAt = issuedAt.AddMinutes(_options.AccessTokenMinutes);

    var claims = new List<Claim>
    {
      new(JwtRegisteredClaimNames.Sub, user.Id.ToString(CultureInfo.InvariantCulture)),
      new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N")),
      new(AuthClaimTypes.Email, user.Email ?? string.Empty),
      new(AuthClaimTypes.Name, user.Name),
      new(AuthClaimTypes.SecurityStamp, securityStamp)
    };

    claims.AddRange(roles.Select(role => new Claim(AuthClaimTypes.Role, role)));

    var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_options.SigningKey));
    var credentials = new SigningCredentials(signingKey, SecurityAlgorithms.HmacSha256);
    var token = new JwtSecurityToken(
      issuer: _options.Issuer,
      audience: _options.Audience,
      claims: claims,
      notBefore: issuedAt,
      expires: expiresAt,
      signingCredentials: credentials);

    var accessToken = new JwtSecurityTokenHandler().WriteToken(token);
    return new IssuedAccessToken(accessToken, expiresAt);
  }
}

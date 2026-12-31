using Microsoft.AspNetCore.Identity;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;

namespace SoleRaw.Api.Services;

public static class UserResponseMapper
{
  public static UserResponseDto Map(ApplicationUser user, IEnumerable<string> roles)
  {
    return new UserResponseDto
    {
      Id = user.Id,
      Name = user.Name,
      Email = user.Email ?? string.Empty,
      Phone = user.PhoneNumber,
      Role = AppRoles.ToClientRole(roles),
      IsBlocked = user.IsBlocked
    };
  }

  public static async Task<UserResponseDto> ToResponseAsync(
    ApplicationUser user,
    UserManager<ApplicationUser> userManager)
  {
    var roles = await userManager.GetRolesAsync(user);
    return Map(user, roles);
  }
}

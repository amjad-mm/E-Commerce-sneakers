using Microsoft.AspNetCore.Identity;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Services;

public record CreateAccountCommand(
  string Name,
  string Email,
  string Password,
  string Role,
  string? Phone = null);

public interface IUserAccountService
{
  Task<(ApplicationUser? User, IdentityResult Result)> CreateAsync(CreateAccountCommand command);
}

public class UserAccountService : IUserAccountService
{
  private readonly UserManager<ApplicationUser> _userManager;

  public UserAccountService(UserManager<ApplicationUser> userManager)
  {
    _userManager = userManager;
  }

  public async Task<(ApplicationUser? User, IdentityResult Result)> CreateAsync(CreateAccountCommand command)
  {
    var email = command.Email.Trim().ToLowerInvariant();
    var name = command.Name.Trim();
    var phone = string.IsNullOrWhiteSpace(command.Phone) ? null : command.Phone.Trim();

    var user = new ApplicationUser
    {
      Name = name,
      Email = email,
      UserName = email,
      PhoneNumber = phone,
      EmailConfirmed = true,
      IsBlocked = false,
      CreatedAt = DateTime.UtcNow
    };

    var createResult = await _userManager.CreateAsync(user, command.Password);
    if (!createResult.Succeeded)
    {
      return (null, createResult);
    }

    var roleResult = await _userManager.AddToRoleAsync(user, command.Role);
    if (!roleResult.Succeeded)
    {
      await _userManager.DeleteAsync(user);
      return (null, roleResult);
    }

    return (user, IdentityResult.Success);
  }
}

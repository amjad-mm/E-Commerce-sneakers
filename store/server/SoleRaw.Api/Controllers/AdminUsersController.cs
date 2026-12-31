using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize(Roles = AppRoles.Admin)]
[Route("api/admin/users")]
public class AdminUsersController : ControllerBase
{
  private readonly UserManager<ApplicationUser> _userManager;
  private readonly IUserAccountService _userAccountService;
  private readonly ICurrentUserService _currentUser;
  private readonly ILogger<AdminUsersController> _logger;

  public AdminUsersController(
    UserManager<ApplicationUser> userManager,
    IUserAccountService userAccountService,
    ICurrentUserService currentUser,
    ILogger<AdminUsersController> logger)
  {
    _userManager = userManager;
    _userAccountService = userAccountService;
    _currentUser = currentUser;
    _logger = logger;
  }

  [HttpGet]
  public async Task<ActionResult<IReadOnlyList<UserResponseDto>>> GetUsers()
  {
    var users = await _userManager.Users
      .AsNoTracking()
      .OrderBy(user => user.Name)
      .ThenBy(user => user.Id)
      .ToListAsync();

    var adminIds = (await _userManager.GetUsersInRoleAsync(AppRoles.Admin))
      .Select(user => user.Id)
      .ToHashSet();

    var response = users
      .Select(user => UserResponseMapper.Map(
        user,
        adminIds.Contains(user.Id) ? [AppRoles.Admin] : [AppRoles.Customer]))
      .ToList();

    return Ok(response);
  }

  [HttpPost]
  public async Task<IActionResult> CreateUser([FromBody] CreateUserRequestDto request)
  {
    var email = request.Email.Trim().ToLowerInvariant();
    var role = request.Role.ToLowerInvariant() switch
    {
      "customer" => AppRoles.Customer,
      "admin" => AppRoles.Admin,
      _ => null
    };

    if (role is null)
    {
      ModelState.AddModelError("role", "Role must be 'customer' or 'admin'.");
      return ValidationProblem(ModelState);
    }

    if (await _userManager.FindByEmailAsync(email) is not null)
    {
      return EmailInUse();
    }

    var (user, result) = await _userAccountService.CreateAsync(new CreateAccountCommand(
      request.Name,
      email,
      request.Password,
      role,
      request.Phone));

    if (user is null || !result.Succeeded)
    {
      if (result.Errors.Any(IdentityProblemMapper.IsDuplicateAccountError))
      {
        return EmailInUse();
      }

      return IdentityProblemMapper.ToProblem(this, result);
    }

    var response = await UserResponseMapper.ToResponseAsync(user, _userManager);
    _logger.LogInformation("Administrator {AdminId} created user {UserId} with role {Role}.", _currentUser.UserId, user.Id, role);
    return StatusCode(StatusCodes.Status201Created, response);
  }

  [HttpPatch("{id:int}/block")]
  public async Task<IActionResult> SetUserBlocked(int id, [FromBody] UpdateUserBlockRequestDto request)
  {
    var user = await _userManager.FindByIdAsync(id.ToString(CultureInfo.InvariantCulture));
    if (user is null)
    {
      return UserNotFound();
    }

    var isBlocked = request.IsBlocked!.Value;

    if (isBlocked && id == _currentUser.GetRequiredUserId())
    {
      return ApiProblem.Create(
        StatusCodes.Status409Conflict,
        "SELF_ACTION_NOT_ALLOWED",
        "Action not allowed",
        "You cannot block your own active administrator account.");
    }

    if (isBlocked && await WouldRemoveLastActiveAdminAsync(user))
    {
      return LastAdminConflict("The final active administrator account cannot be blocked.");
    }

    user.IsBlocked = isBlocked;
    var updateResult = await _userManager.UpdateAsync(user);
    if (!updateResult.Succeeded)
    {
      return IdentityProblemMapper.ToProblem(this, updateResult);
    }

    if (isBlocked)
    {
      var stampResult = await _userManager.UpdateSecurityStampAsync(user);
      if (!stampResult.Succeeded)
      {
        return IdentityProblemMapper.ToProblem(this, stampResult);
      }
    }

    var response = await UserResponseMapper.ToResponseAsync(user, _userManager);
    _logger.LogInformation("Administrator {AdminId} set block state for user {UserId} to {IsBlocked}.", _currentUser.UserId, user.Id, isBlocked);
    return Ok(response);
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> DeleteUser(int id)
  {
    var user = await _userManager.FindByIdAsync(id.ToString(CultureInfo.InvariantCulture));
    if (user is null)
    {
      return UserNotFound();
    }

    if (id == _currentUser.GetRequiredUserId())
    {
      return ApiProblem.Create(
        StatusCodes.Status409Conflict,
        "SELF_ACTION_NOT_ALLOWED",
        "Action not allowed",
        "You cannot delete your own active administrator account.");
    }

    if (await WouldRemoveLastActiveAdminAsync(user))
    {
      return LastAdminConflict("The final active administrator account cannot be deleted.");
    }

    var deleteResult = await _userManager.DeleteAsync(user);
    if (!deleteResult.Succeeded)
    {
      return IdentityProblemMapper.ToProblem(this, deleteResult);
    }

    _logger.LogInformation("Administrator {AdminId} deleted user {UserId}.", _currentUser.UserId, id);
    return NoContent();
  }

  private async Task<bool> WouldRemoveLastActiveAdminAsync(ApplicationUser user)
  {
    if (!await _userManager.IsInRoleAsync(user, AppRoles.Admin))
    {
      return false;
    }

    var admins = await _userManager.GetUsersInRoleAsync(AppRoles.Admin);
    return !admins.Any(admin => admin.Id != user.Id && !admin.IsBlocked);
  }

  private IActionResult EmailInUse()
  {
    return ApiProblem.Create(
      StatusCodes.Status409Conflict,
      "EMAIL_IN_USE",
      "Email already registered",
      "An account with this email already exists.");
  }

  private IActionResult UserNotFound()
  {
    return ApiProblem.Create(
      StatusCodes.Status404NotFound,
      "USER_NOT_FOUND",
      "User not found",
      "The requested user account does not exist.");
  }

  private IActionResult LastAdminConflict(string detail)
  {
    return ApiProblem.Create(
      StatusCodes.Status409Conflict,
      "LAST_ADMIN",
      "Action not allowed",
      detail);
  }
}

using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/profile")]
public class ProfileController : ControllerBase
{
  private readonly UserManager<ApplicationUser> _userManager;
  private readonly ICurrentUserService _currentUser;
  private readonly ILogger<ProfileController> _logger;

  public ProfileController(
    UserManager<ApplicationUser> userManager,
    ICurrentUserService currentUser,
    ILogger<ProfileController> logger)
  {
    _userManager = userManager;
    _currentUser = currentUser;
    _logger = logger;
  }

  [HttpGet]
  public async Task<IActionResult> GetProfile()
  {
    var user = await GetCurrentUserAsync();
    if (user is null)
    {
      return InvalidSession();
    }

    return Ok(MapProfile(user));
  }

  [HttpPut]
  public async Task<IActionResult> UpdateProfile([FromBody] UpdateProfileRequestDto request)
  {
    var user = await GetCurrentUserAsync();
    if (user is null)
    {
      return InvalidSession();
    }

    var name = request.Name.Trim();
    if (name.Length < 2)
    {
      ModelState.AddModelError("name", "Name must be at least 2 characters.");
      return ValidationProblem(ModelState);
    }

    user.Name = name;
    user.PhoneNumber = string.IsNullOrWhiteSpace(request.PhoneNumber)
      ? null
      : request.PhoneNumber.Trim();

    var result = await _userManager.UpdateAsync(user);
    if (!result.Succeeded)
    {
      return IdentityProblemMapper.ToProblem(this, result);
    }

    _logger.LogInformation("User {UserId} updated profile.", user.Id);
    return Ok(MapProfile(user));
  }

  [HttpPost("change-password")]
  public async Task<IActionResult> ChangePassword([FromBody] ChangePasswordRequestDto request)
  {
    var user = await GetCurrentUserAsync();
    if (user is null)
    {
      return InvalidSession();
    }

    var result = await _userManager.ChangePasswordAsync(
      user,
      request.CurrentPassword,
      request.NewPassword);

    if (!result.Succeeded)
    {
      if (result.Errors.Any(error => error.Code == "PasswordMismatch"))
      {
        return ApiProblem.Create(
          StatusCodes.Status400BadRequest,
          "INVALID_CURRENT_PASSWORD",
          "Current password is incorrect",
          "The current password is incorrect.");
      }

      return IdentityProblemMapper.ToProblem(this, result);
    }

    _logger.LogInformation("User {UserId} changed password.", user.Id);
    return NoContent();
  }

  private async Task<ApplicationUser?> GetCurrentUserAsync()
  {
    var userId = _currentUser.GetRequiredUserId();
    return await _userManager.FindByIdAsync(
      userId.ToString(CultureInfo.InvariantCulture));
  }

  private static ProfileResponseDto MapProfile(ApplicationUser user)
  {
    return new ProfileResponseDto
    {
      Id = user.Id,
      Name = user.Name,
      Email = user.Email ?? string.Empty,
      PhoneNumber = user.PhoneNumber,
      CreatedAt = user.CreatedAt
    };
  }

  private IActionResult InvalidSession()
  {
    return ApiProblem.Create(
      StatusCodes.Status401Unauthorized,
      "INVALID_SESSION",
      "Session is no longer valid",
      "Please sign in again.");
  }
}

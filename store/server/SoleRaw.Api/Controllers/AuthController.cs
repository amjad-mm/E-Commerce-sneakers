using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
  private static readonly ApplicationUser DummyPasswordUser = new();
  private static readonly string DummyPasswordHash =
    new PasswordHasher<ApplicationUser>().HashPassword(
      DummyPasswordUser,
      $"Dummy!{Guid.NewGuid():N}aA1");

  private readonly UserManager<ApplicationUser> _userManager;
  private readonly SignInManager<ApplicationUser> _signInManager;
  private readonly IJwtTokenService _jwtTokenService;
  private readonly IUserAccountService _userAccountService;
  private readonly ICurrentUserService _currentUser;
  private readonly ILogger<AuthController> _logger;

  public AuthController(
    UserManager<ApplicationUser> userManager,
    SignInManager<ApplicationUser> signInManager,
    IJwtTokenService jwtTokenService,
    IUserAccountService userAccountService,
    ICurrentUserService currentUser,
    ILogger<AuthController> logger)
  {
    _userManager = userManager;
    _signInManager = signInManager;
    _jwtTokenService = jwtTokenService;
    _userAccountService = userAccountService;
    _currentUser = currentUser;
    _logger = logger;
  }

  [HttpPost("register")]
  [EnableRateLimiting("auth")]
  public async Task<IActionResult> Register([FromBody] RegisterRequestDto request)
  {
    var email = request.Email.Trim().ToLowerInvariant();

    if (await _userManager.FindByEmailAsync(email) is not null)
    {
      return EmailInUse();
    }

    var (user, result) = await _userAccountService.CreateAsync(new CreateAccountCommand(
      request.Name,
      email,
      request.Password,
      AppRoles.Customer));

    if (user is null || !result.Succeeded)
    {
      if (result.Errors.Any(IdentityProblemMapper.IsDuplicateAccountError))
      {
        return EmailInUse();
      }

      return IdentityProblemMapper.ToProblem(this, result);
    }

    var response = await UserResponseMapper.ToResponseAsync(user, _userManager);
    _logger.LogInformation("Customer account {UserId} registered.", user.Id);
    return StatusCode(StatusCodes.Status201Created, response);
  }

  [HttpPost("login")]
  [EnableRateLimiting("auth")]
  public async Task<IActionResult> Login([FromBody] LoginRequestDto request)
  {
    var email = request.Email.Trim().ToLowerInvariant();
    var user = await _userManager.FindByEmailAsync(email);

    if (user is null)
    {
      // Keep the no-account path computationally similar to the wrong-password path.
      _userManager.PasswordHasher.VerifyHashedPassword(DummyPasswordUser, DummyPasswordHash, request.Password);
      return InvalidCredentials();
    }

    var signInResult = await _signInManager.CheckPasswordSignInAsync(
      user,
      request.Password,
      lockoutOnFailure: true);

    if (signInResult.IsLockedOut)
    {
      return ApiProblem.Create(
        StatusCodes.Status423Locked,
        "ACCOUNT_LOCKED",
        "Account temporarily locked",
        "Too many failed sign-in attempts. Please try again later.");
    }

    if (!signInResult.Succeeded)
    {
      return InvalidCredentials();
    }

    if (user.IsBlocked)
    {
      return AccountBlocked(user.Email ?? email);
    }

    var token = await _jwtTokenService.CreateAccessTokenAsync(user);
    var response = new AuthResponseDto
    {
      AccessToken = token.AccessToken,
      TokenType = "Bearer",
      ExpiresAt = token.ExpiresAt,
      User = await UserResponseMapper.ToResponseAsync(user, _userManager)
    };

    _logger.LogInformation("User {UserId} signed in.", user.Id);
    return Ok(response);
  }

  [Authorize]
  [HttpGet("me")]
  public async Task<IActionResult> GetCurrentUser()
  {
    var userId = _currentUser.GetRequiredUserId();
    var user = await _userManager.FindByIdAsync(userId.ToString(CultureInfo.InvariantCulture));

    if (user is null)
    {
      return ApiProblem.Create(
        StatusCodes.Status401Unauthorized,
        "INVALID_SESSION",
        "Session is no longer valid",
        "Please sign in again.");
    }

    if (user.IsBlocked)
    {
      return AccountBlocked(user.Email ?? string.Empty);
    }

    return Ok(await UserResponseMapper.ToResponseAsync(user, _userManager));
  }

  private IActionResult EmailInUse()
  {
    return ApiProblem.Create(
      StatusCodes.Status409Conflict,
      "EMAIL_IN_USE",
      "Email already registered",
      "An account with this email already exists.");
  }

  private IActionResult InvalidCredentials()
  {
    return ApiProblem.Create(
      StatusCodes.Status401Unauthorized,
      "INVALID_CREDENTIALS",
      "Invalid credentials",
      "Invalid email or password.");
  }

  private IActionResult AccountBlocked(string email)
  {
    return ApiProblem.Create(
      StatusCodes.Status403Forbidden,
      "ACCOUNT_BLOCKED",
      "Account blocked",
      "This account has been blocked by an administrator.",
      new Dictionary<string, object?> { ["email"] = email });
  }
}

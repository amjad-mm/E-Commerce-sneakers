using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;

namespace SoleRaw.Api.Helpers;

public static class IdentityProblemMapper
{
  public static IActionResult ToProblem(ControllerBase controller, IdentityResult result)
  {
    if (result.Errors.Any(IsDuplicateAccountError))
    {
      return ApiProblem.Create(
        StatusCodes.Status409Conflict,
        "EMAIL_IN_USE",
        "Email already registered",
        "An account with this email already exists.");
    }

    foreach (var error in result.Errors)
    {
      var key = error.Code.Contains("Password", StringComparison.OrdinalIgnoreCase)
        ? "password"
        : error.Code.Contains("Email", StringComparison.OrdinalIgnoreCase) ||
          error.Code.Contains("UserName", StringComparison.OrdinalIgnoreCase)
            ? "email"
            : "account";

      controller.ModelState.AddModelError(key, error.Description);
    }

    return controller.ValidationProblem(controller.ModelState);
  }

  public static bool IsDuplicateAccountError(IdentityError error)
  {
    return error.Code is "DuplicateEmail" or "DuplicateUserName";
  }
}

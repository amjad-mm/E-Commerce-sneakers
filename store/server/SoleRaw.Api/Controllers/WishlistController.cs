using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/wishlist")]
public class WishlistController : ControllerBase
{
  private readonly IWishlistService _wishlistService;
  private readonly ICurrentUserService _currentUser;

  public WishlistController(IWishlistService wishlistService, ICurrentUserService currentUser)
  {
    _wishlistService = wishlistService;
    _currentUser = currentUser;
  }

  [HttpGet]
  public async Task<IActionResult> GetWishlist(CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    return Ok(await _wishlistService.GetWishlistAsync(userId, cancellationToken));
  }

  [HttpPost("items")]
  public async Task<IActionResult> AddItem(
    [FromBody] AddWishlistItemRequestDto request,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _wishlistService.AddItemAsync(userId, request, cancellationToken));
    }
    catch (WishlistOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpDelete("items/{productId:int}")]
  public async Task<IActionResult> RemoveItem(
    int productId,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _wishlistService.RemoveItemAsync(userId, productId, cancellationToken));
    }
    catch (WishlistOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpGet("contains/{productId:int}")]
  public async Task<IActionResult> Contains(
    int productId,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _wishlistService.ContainsAsync(userId, productId, cancellationToken));
    }
    catch (WishlistOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  private IActionResult ToProblem(WishlistOperationException exception)
  {
    return ApiProblem.Create(
      exception.StatusCode,
      exception.Code,
      exception.Title,
      exception.Message);
  }
}

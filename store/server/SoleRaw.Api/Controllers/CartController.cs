using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/cart")]
public class CartController : ControllerBase
{
  private readonly ICartService _cartService;
  private readonly ICurrentUserService _currentUser;

  public CartController(ICartService cartService, ICurrentUserService currentUser)
  {
    _cartService = cartService;
    _currentUser = currentUser;
  }

  [HttpGet]
  public async Task<IActionResult> GetCart(CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    return Ok(await _cartService.GetCartAsync(userId, cancellationToken));
  }

  [HttpPost("items")]
  public async Task<IActionResult> AddItem(
    [FromBody] AddCartItemRequestDto request,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _cartService.AddItemAsync(userId, request, cancellationToken));
    }
    catch (CartOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpPut("items/{productId:int}")]
  public async Task<IActionResult> UpdateItem(
    int productId,
    [FromBody] UpdateCartItemRequestDto request,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _cartService.UpdateItemAsync(userId, productId, request, cancellationToken));
    }
    catch (CartOperationException exception)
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
      return Ok(await _cartService.RemoveItemAsync(userId, productId, cancellationToken));
    }
    catch (CartOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpDelete]
  public async Task<IActionResult> ClearCart(CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _cartService.ClearAsync(userId, cancellationToken));
    }
    catch (CartOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  private IActionResult ToProblem(CartOperationException exception)
  {
    return ApiProblem.Create(
      exception.StatusCode,
      exception.Code,
      exception.Title,
      exception.Message);
  }
}

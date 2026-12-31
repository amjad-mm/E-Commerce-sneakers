using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/orders")]
public class OrdersController : ControllerBase
{
  private const int DefaultPageSize = 20;

  private readonly IOrderService _orderService;
  private readonly ICurrentUserService _currentUser;

  public OrdersController(IOrderService orderService, ICurrentUserService currentUser)
  {
    _orderService = orderService;
    _currentUser = currentUser;
  }

  [HttpPost]
  public async Task<IActionResult> CreateOrder(
    [FromBody] CreateOrderRequestDto request,
    [FromHeader(Name = "Idempotency-Key")] string? idempotencyKey,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      var order = await _orderService.CreateOrderAsync(
        userId,
        _currentUser.Email,
        request,
        idempotencyKey,
        cancellationToken);
      return CreatedAtAction(nameof(GetOrder), new { id = order.Id }, order);
    }
    catch (OrderOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpGet]
  public async Task<IActionResult> GetOrders(
    [FromQuery] int page = 1,
    [FromQuery] int pageSize = DefaultPageSize,
    CancellationToken cancellationToken = default)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      var orders = await _orderService.GetOrdersAsync(
        userId,
        _currentUser.Email,
        page,
        pageSize,
        cancellationToken);
      return Ok(orders);
    }
    catch (OrderOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpGet("{id}")]
  public async Task<IActionResult> GetOrder(
    string id,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      var order = await _orderService.GetOrderAsync(
        userId,
        _currentUser.Email,
        id,
        cancellationToken);
      return Ok(order);
    }
    catch (OrderOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  private IActionResult ToProblem(OrderOperationException exception)
  {
    return ApiProblem.Create(
      exception.StatusCode,
      exception.Code,
      exception.Title,
      exception.Message);
  }
}

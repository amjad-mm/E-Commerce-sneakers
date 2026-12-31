using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Helpers;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/addresses")]
public class AddressesController : ControllerBase
{
  private readonly IAddressService _addressService;
  private readonly ICurrentUserService _currentUser;

  public AddressesController(IAddressService addressService, ICurrentUserService currentUser)
  {
    _addressService = addressService;
    _currentUser = currentUser;
  }

  [HttpGet]
  public async Task<IActionResult> GetAddresses(CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    return Ok(await _addressService.GetAddressesAsync(userId, cancellationToken));
  }

  [HttpGet("{id:int}")]
  public async Task<IActionResult> GetAddress(int id, CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _addressService.GetAddressAsync(userId, id, cancellationToken));
    }
    catch (AddressOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpPost]
  public async Task<IActionResult> CreateAddress(
    [FromBody] SaveAddressRequestDto request,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      var created = await _addressService.CreateAsync(userId, request, cancellationToken);
      return CreatedAtAction(nameof(GetAddress), new { id = created.Id }, created);
    }
    catch (AddressOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpPut("{id:int}")]
  public async Task<IActionResult> UpdateAddress(
    int id,
    [FromBody] SaveAddressRequestDto request,
    CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _addressService.UpdateAsync(userId, id, request, cancellationToken));
    }
    catch (AddressOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpDelete("{id:int}")]
  public async Task<IActionResult> DeleteAddress(int id, CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      await _addressService.DeleteAsync(userId, id, cancellationToken);
      return NoContent();
    }
    catch (AddressOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  [HttpPatch("{id:int}/default")]
  public async Task<IActionResult> SetDefaultAddress(int id, CancellationToken cancellationToken)
  {
    var userId = _currentUser.GetRequiredUserId();
    try
    {
      return Ok(await _addressService.SetDefaultAsync(userId, id, cancellationToken));
    }
    catch (AddressOperationException exception)
    {
      return ToProblem(exception);
    }
  }

  private IActionResult ToProblem(AddressOperationException exception)
  {
    return ApiProblem.Create(
      exception.StatusCode,
      exception.Code,
      exception.Title,
      exception.Message);
  }
}

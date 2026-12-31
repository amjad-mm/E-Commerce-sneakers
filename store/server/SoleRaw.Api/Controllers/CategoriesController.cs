using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SoleRaw.Api.Data;
using SoleRaw.Api.DTOs;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class CategoriesController : ControllerBase
{
  private readonly ApplicationDbContext _context;

  public CategoriesController(ApplicationDbContext context)
  {
    _context = context;
  }

  [HttpGet]
  public async Task<ActionResult<IEnumerable<CategoryResponseDto>>> GetCategories()
  {
    var categories = await _context.Categories
      .Select(c => new CategoryResponseDto
      {
        Id = c.Id,
        Name = c.Name
      })
      .ToListAsync();

    return Ok(categories);
  }
}

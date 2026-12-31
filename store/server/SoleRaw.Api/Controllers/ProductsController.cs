
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using SoleRaw.Api.Data;
using SoleRaw.Api.Models;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Security;

namespace SoleRaw.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ProductsController : ControllerBase
{
    private readonly ApplicationDbContext _context;

    public ProductsController(ApplicationDbContext context)
    {
        _context = context;
    }

    // GET: api/products
    [HttpGet]
    public async Task<IActionResult> GetProducts(
        string? search,
        string? brand,
        int? categoryId,
        decimal? minPrice,
        decimal? maxPrice,
        string sortBy = "id",
        string sortOrder = "desc",
        int page = 1,
        int pageSize = 10)
    {
        // 1. Validate query parameters
        if (page < 1 || pageSize < 1 || pageSize > 100)
            return BadRequest("Invalid page or pageSize.");

        if (minPrice < 0 || maxPrice < 0 ||
            (minPrice.HasValue && maxPrice.HasValue &&
             minPrice > maxPrice))
            return BadRequest("Invalid price range.");

        sortBy = sortBy?.ToLowerInvariant() ?? "id";
        sortOrder = sortOrder?.ToLowerInvariant() ?? "desc";

        if (sortBy != "id" && sortBy != "name" && sortBy != "price")
            return BadRequest("Invalid sortBy value.");

        if (sortOrder != "asc" && sortOrder != "desc")
            return BadRequest("Invalid sortOrder value.");

        // 2. Start database query
        var query = _context.Products.AsQueryable();

        // 3. Search by name, brand, SKU or tag
        if (!string.IsNullOrWhiteSpace(search))
        {
            query = query.Where(p =>
                p.Name.Contains(search) ||
                p.Brand.Contains(search) ||
                p.Sku.Contains(search) ||
                p.Tag.Contains(search));
        }

        // 4. Filter by brand
        if (!string.IsNullOrWhiteSpace(brand))
            query = query.Where(p => p.Brand == brand);

        // 5. Filter by category
        if (categoryId.HasValue)
            query = query.Where(p => p.CategoryId == categoryId);

        // 6. Filter by price
        if (minPrice.HasValue)
            query = query.Where(p => p.Price >= minPrice.Value);

        if (maxPrice.HasValue)
            query = query.Where(p => p.Price <= maxPrice.Value);

        // 7. Sorting
        query = sortBy switch
        {
            "name" => sortOrder == "asc"
                ? query.OrderBy(p => p.Name)
                : query.OrderByDescending(p => p.Name),

            "price" => sortOrder == "asc"
                ? query.OrderBy(p => p.Price)
                : query.OrderByDescending(p => p.Price),

            _ => sortOrder == "asc"
                ? query.OrderBy(p => p.Id)
                : query.OrderByDescending(p => p.Id)
        };

        // 8. Get total matching products
        var totalCount = await query.CountAsync();

        // 9. Pagination and DTO mapping
        var products = await query
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .Select(p => new ProductResponseDto
            {
                Id = p.Id,
                Name = p.Name,
                Brand = p.Brand,
                Price = p.Price,

                Image = p.Image,
                Images = p.Images,
                Description = p.Description,

                CategoryId = p.CategoryId,
                Category = p.Category != null
                    ? p.Category.Name
                    : string.Empty,

                Tag = p.Tag,
                Sku = p.Sku,
                Weight = p.Weight,
                Colorway = p.Colorway,
                Spec = p.Spec,
                Theme = p.Theme
            })
            .ToListAsync();

        // 10. Return paginated response
        return Ok(new
        {
            Page = page,
            PageSize = pageSize,
            TotalCount = totalCount,
            TotalPages = (int)Math.Ceiling(
                (double)totalCount / pageSize),
            Data = products
        });
    }

    // GET: api/products/brands
    [HttpGet("brands")]
    public async Task<IActionResult> GetBrands()
    {
        var brands = await _context.Products
            .Where(p => p.Brand.Trim() != "")
            .Select(p => p.Brand.Trim())
            .Distinct()
            .OrderBy(brand => brand)
            .ToListAsync();

        return Ok(brands);
    }

    // GET: api/products/1
    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetProductById(int id)
    {
        var product = await _context.Products
            .Where(p => p.Id == id)
            .Select(p => new ProductResponseDto
            {
                Id = p.Id,
                Name = p.Name,
                Brand = p.Brand,
                Price = p.Price,

                Image = p.Image,
                Images = p.Images,
                Description = p.Description,

                CategoryId = p.CategoryId,
                Category = p.Category != null
                    ? p.Category.Name
                    : string.Empty,

                Tag = p.Tag,
                Sku = p.Sku,
                Weight = p.Weight,
                Colorway = p.Colorway,
                Spec = p.Spec,
                Theme = p.Theme
            })
            .FirstOrDefaultAsync();

        if (product == null)
            return NotFound("Product not found.");

        return Ok(product);
    }

    // POST: api/products
    [HttpPost]
    [Authorize(Roles = AppRoles.Admin)]
    public async Task<IActionResult> AddProduct(
        CreateProductDto productDto)
    {
        // Validate category
        if (productDto.CategoryId.HasValue)
        {
            var categoryExists = await _context.Categories
                .AnyAsync(c => c.Id == productDto.CategoryId.Value);

            if (!categoryExists)
                return BadRequest("Invalid CategoryId.");
        }

        // Map DTO to Product entity
        var product = new Product
        {
            Name = productDto.Name,
            Brand = productDto.Brand,
            Price = productDto.Price,

            Image = productDto.Image,
            Images = productDto.Images,
            Description = productDto.Description,

            CategoryId = productDto.CategoryId,

            Tag = productDto.Tag,
            Sku = productDto.Sku,
            Weight = productDto.Weight,
            Colorway = productDto.Colorway,
            Spec = productDto.Spec,
            Theme = productDto.Theme
        };

        _context.Products.Add(product);

        await _context.SaveChangesAsync();

        // Return the created product
        var response = await _context.Products
            .Where(p => p.Id == product.Id)
            .Select(p => new ProductResponseDto
            {
                Id = p.Id,
                Name = p.Name,
                Brand = p.Brand,
                Price = p.Price,

                Image = p.Image,
                Images = p.Images,
                Description = p.Description,

                CategoryId = p.CategoryId,
                Category = p.Category != null
                    ? p.Category.Name
                    : string.Empty,

                Tag = p.Tag,
                Sku = p.Sku,
                Weight = p.Weight,
                Colorway = p.Colorway,
                Spec = p.Spec,
                Theme = p.Theme
            })
            .FirstAsync();

        return CreatedAtAction(
            nameof(GetProductById),
            new { id = product.Id },
            response
        );
    }

    // PUT: api/products/1
    [HttpPut("{id:int}")]
    [Authorize(Roles = AppRoles.Admin)]
    public async Task<IActionResult> UpdateProduct(
        int id,
        UpdateProductDto updateProductDto)
    {
        var product = await _context.Products.FindAsync(id);

        if (product == null)
            return NotFound("Product not found.");

        // Validate category
        if (updateProductDto.CategoryId.HasValue)
        {
            var categoryExists = await _context.Categories
                .AnyAsync(c => c.Id == updateProductDto.CategoryId.Value);

            if (!categoryExists)
                return BadRequest("Invalid CategoryId.");
        }

        // Update product fields
        product.Name = updateProductDto.Name;
        product.Brand = updateProductDto.Brand;
        product.Price = updateProductDto.Price;

        product.Image = updateProductDto.Image;
        product.Images = updateProductDto.Images;
        product.Description = updateProductDto.Description;

        product.CategoryId = updateProductDto.CategoryId;

        product.Tag = updateProductDto.Tag;
        product.Sku = updateProductDto.Sku;
        product.Weight = updateProductDto.Weight;
        product.Colorway = updateProductDto.Colorway;
        product.Spec = updateProductDto.Spec;
        product.Theme = updateProductDto.Theme;

        await _context.SaveChangesAsync();

        var response = await _context.Products
            .Where(p => p.Id == product.Id)
            .Select(p => new ProductResponseDto
            {
                Id = p.Id,
                Name = p.Name,
                Brand = p.Brand,
                Price = p.Price,

                Image = p.Image,
                Images = p.Images,
                Description = p.Description,

                CategoryId = p.CategoryId,
                Category = p.Category != null
                    ? p.Category.Name
                    : string.Empty,

                Tag = p.Tag,
                Sku = p.Sku,
                Weight = p.Weight,
                Colorway = p.Colorway,
                Spec = p.Spec,
                Theme = p.Theme
            })
            .FirstAsync();

        return Ok(response);
    }

    // DELETE: api/products/1
    [HttpDelete("{id:int}")]
    [Authorize(Roles = AppRoles.Admin)]
    public async Task<IActionResult> DeleteProduct(int id)
    {
        var product = await _context.Products.FindAsync(id);

        if (product == null)
            return NotFound("Product not found.");

        _context.Products.Remove(product);

        await _context.SaveChangesAsync();

        return NoContent();
    }
}

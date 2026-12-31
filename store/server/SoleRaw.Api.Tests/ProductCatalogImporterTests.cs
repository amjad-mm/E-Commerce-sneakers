using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using SoleRaw.Api.Data;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Tests;

public sealed class ProductCatalogImporterTests : IClassFixture<ProductImportDatabaseFixture>
{
  private static readonly string[] VerifiedSkus =
  [
    "AD-HQ6339-WHT",
    "NK-DD1391-100",
    "NB-ML2002RK-BLK",
    "AS-1201A019-105"
  ];

  private readonly ProductImportDatabaseFixture _fixture;

  public ProductCatalogImporterTests(ProductImportDatabaseFixture fixture)
  {
    _fixture = fixture;
  }

  [Fact]
  public async Task ImportAsync_ImportsVerifiedProductsOnce_PreservesExistingProducts_AndSkipsExcludedItems()
  {
    var storeRoot = ResolveStoreRoot();
    var sourcePath = Path.Combine(storeRoot, "db.json");
    var publicAssetsRoot = Path.Combine(storeRoot, "public");

    await using var db = _fixture.CreateContext();

    var running = new Category { Name = "Running" };
    var lifestyle = new Category { Name = "Lifestyle" };
    db.Categories.AddRange(running, lifestyle);
    await db.SaveChangesAsync();

    var existingProduct = new Product
    {
      Name = "Existing Kept Product",
      Brand = "SoleRaw",
      Price = 4321m,
      Image = "/asset/products/product1.png",
      Images = ["/asset/products/product1.png"],
      Description = "Existing catalog entry that must remain untouched.",
      Tag = "KEEP",
      Sku = "KEEP-001",
      Weight = "500G",
      Colorway = "BLACK",
      Spec = "UNCHANGED",
      Theme = "lime",
      CategoryId = running.Id
    };

    db.Products.Add(existingProduct);
    await db.SaveChangesAsync();

    var existingProductId = existingProduct.Id;
    db.ChangeTracker.Clear();

    var firstResult = await ProductCatalogImporter.ImportAsync(db, sourcePath, publicAssetsRoot);

    Assert.Equal(4, firstResult.Inserted.Count);
    Assert.Equal(2, firstResult.Skipped.Count);
    Assert.All(firstResult.Skipped, skipped => Assert.Contains("Excluded", skipped.Reason));
    Assert.Equal(
      VerifiedSkus.OrderBy(sku => sku),
      firstResult.Inserted.Select(product => product.Sku).OrderBy(sku => sku));

    db.ChangeTracker.Clear();
    var secondResult = await ProductCatalogImporter.ImportAsync(db, sourcePath, publicAssetsRoot);

    Assert.Empty(secondResult.Inserted);
    Assert.Equal(6, secondResult.Skipped.Count);
    Assert.Equal(4, secondResult.Skipped.Count(skipped => skipped.Reason.Contains("already exists")));
    Assert.Equal(2, secondResult.Skipped.Count(skipped => skipped.Reason.Contains("Excluded")));

    db.ChangeTracker.Clear();
    var storedProducts = await db.Products
      .AsNoTracking()
      .Include(product => product.Category)
      .ToListAsync();

    Assert.Equal(5, storedProducts.Count);

    var preservedProduct = Assert.Single(storedProducts, product => product.Id == existingProductId);
    Assert.Equal("Existing Kept Product", preservedProduct.Name);
    Assert.Equal("SoleRaw", preservedProduct.Brand);
    Assert.Equal(4321m, preservedProduct.Price);
    Assert.Equal("KEEP-001", preservedProduct.Sku);
    Assert.Equal(running.Id, preservedProduct.CategoryId);
    Assert.Equal(["/asset/products/product1.png"], preservedProduct.Images);

    var importedBySku = storedProducts
      .Where(product => product.Id != existingProductId)
      .ToDictionary(product => product.Sku, StringComparer.OrdinalIgnoreCase);

    Assert.Equal(VerifiedSkus.Length, importedBySku.Count);
    Assert.DoesNotContain(storedProducts, product => product.Sku is "nk sg" or "qwerty");
    Assert.DoesNotContain(
      storedProducts,
      product => product.Image.StartsWith("data:", StringComparison.OrdinalIgnoreCase) ||
        product.Images.Any(image => image.StartsWith("data:", StringComparison.OrdinalIgnoreCase)));

    using var sourceDocument = JsonDocument.Parse(await File.ReadAllTextAsync(sourcePath));
    foreach (var sourceProduct in sourceDocument.RootElement.GetProperty("products").EnumerateArray())
    {
      var sku = sourceProduct.GetProperty("sku").GetString()!;
      if (!VerifiedSkus.Contains(sku, StringComparer.OrdinalIgnoreCase))
      {
        continue;
      }

      var storedProduct = importedBySku[sku];
      Assert.Equal(sourceProduct.GetProperty("name").GetString(), storedProduct.Name);
      Assert.Equal(sourceProduct.GetProperty("brand").GetString(), storedProduct.Brand);
      Assert.Equal(sourceProduct.GetProperty("price").GetDecimal(), storedProduct.Price);
      Assert.Equal(sourceProduct.GetProperty("description").GetString(), storedProduct.Description);
      Assert.Equal(sourceProduct.GetProperty("category").GetString(), storedProduct.Category?.Name);
      Assert.Equal(sourceProduct.GetProperty("tag").GetString(), storedProduct.Tag);
      Assert.Equal(sourceProduct.GetProperty("weight").GetString(), storedProduct.Weight);
      Assert.Equal(sourceProduct.GetProperty("colorway").GetString(), storedProduct.Colorway);
      Assert.Equal(sourceProduct.GetProperty("spec").GetString(), storedProduct.Spec);
      Assert.Equal(sourceProduct.GetProperty("theme").GetString(), storedProduct.Theme);
      Assert.Equal(sourceProduct.GetProperty("image").GetString(), storedProduct.Image);
      Assert.Empty(storedProduct.Images);

      var expectedCategoryId = storedProduct.Category?.Name == "Running"
        ? running.Id
        : lifestyle.Id;
      Assert.Equal(expectedCategoryId, storedProduct.CategoryId);
    }
  }

  private static string ResolveStoreRoot()
  {
    var searchStarts = new[]
    {
      AppContext.BaseDirectory,
      Directory.GetCurrentDirectory()
    };

    foreach (var searchStart in searchStarts)
    {
      var directory = new DirectoryInfo(searchStart);
      while (directory is not null)
      {
        if (IsStoreRoot(directory.FullName))
        {
          return directory.FullName;
        }

        var nestedStore = Path.Combine(directory.FullName, "store");
        if (IsStoreRoot(nestedStore))
        {
          return nestedStore;
        }

        directory = directory.Parent;
      }
    }

    throw new InvalidOperationException(
      "Unable to locate store root containing db.json and public/asset/products for importer tests.");
  }

  private static bool IsStoreRoot(string path) =>
    File.Exists(Path.Combine(path, "db.json")) &&
    Directory.Exists(Path.Combine(path, "public", "asset", "products"));
}

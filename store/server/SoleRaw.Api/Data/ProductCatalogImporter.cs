using System.Data;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Data;

public sealed record ProductImportInserted(
  int ProductId,
  string Name,
  string Sku,
  string Category,
  int CategoryId,
  string Image);

public sealed record ProductImportSkipped(
  string Name,
  string Sku,
  string Reason);

public sealed record ProductImportResult(
  IReadOnlyList<ProductImportInserted> Inserted,
  IReadOnlyList<ProductImportSkipped> Skipped);

public static class ProductCatalogImporter
{
  private const string ImportLockResource = "catalog:products:import";
  private const int ImportLockTimeoutMilliseconds = 15000;

  private static readonly string[] VerifiedSkus =
  [
    "AD-HQ6339-WHT",
    "NK-DD1391-100",
    "NB-ML2002RK-BLK",
    "AS-1201A019-105"
  ];

  private static readonly HashSet<string> VerifiedSkuSet =
    new(VerifiedSkus, StringComparer.OrdinalIgnoreCase);

  private static readonly HashSet<string> AllowedThemes =
    new(["lime", "blue", "peach", "dark", "purple"], StringComparer.OrdinalIgnoreCase);

  private static readonly JsonSerializerOptions SourceJsonOptions = new()
  {
    PropertyNameCaseInsensitive = true
  };

  public static async Task<ProductImportResult> ImportAsync(
    ApplicationDbContext context,
    string sourceFilePath,
    string publicAssetsRoot,
    CancellationToken cancellationToken = default)
  {
    if (!Directory.Exists(publicAssetsRoot))
    {
      throw new DirectoryNotFoundException(
        $"Public assets directory was not found: {publicAssetsRoot}");
    }

    var sourceProducts = await LoadSourceProductsAsync(sourceFilePath, cancellationToken);

    var candidates = new List<SourceProduct>();
    var skipped = new List<ProductImportSkipped>();

    foreach (var sourceProduct in sourceProducts)
    {
      var sourceSku = NormalizeSku(sourceProduct.Sku);
      if (!VerifiedSkuSet.Contains(sourceSku))
      {
        skipped.Add(new ProductImportSkipped(
          FormatDisplayValue(sourceProduct.Name, "(unnamed)"),
          FormatDisplayValue(sourceSku, "(empty SKU)"),
          "Excluded custom/test product; not in the verified import allowlist"));
        continue;
      }

      candidates.Add(sourceProduct);
    }

    var duplicateSourceSku = candidates
      .GroupBy(product => NormalizeSku(product.Sku), StringComparer.OrdinalIgnoreCase)
      .FirstOrDefault(group => group.Count() > 1);

    if (duplicateSourceSku is not null)
    {
      throw new InvalidOperationException(
        $"The source catalog contains duplicate SKU '{duplicateSourceSku.Key}'.");
    }

    var availableSkus = candidates
      .Select(product => NormalizeSku(product.Sku))
      .ToHashSet(StringComparer.OrdinalIgnoreCase);
    var missingSkus = VerifiedSkus.Where(sku => !availableSkus.Contains(sku)).ToArray();

    if (missingSkus.Length > 0)
    {
      throw new InvalidOperationException(
        $"The source catalog is missing verified SKU(s): {string.Join(", ", missingSkus)}.");
    }

    var preparedProducts = candidates
      .Select(product => PrepareProduct(product, publicAssetsRoot))
      .ToList();

    await using var transaction = await context.Database.BeginTransactionAsync(
      IsolationLevel.ReadCommitted,
      cancellationToken);

    await AcquireImportLockAsync(context, cancellationToken);

    var existingProducts = await context.Products
      .AsNoTracking()
      .Where(product => product.Sku != string.Empty)
      .Select(product => new { product.Id, product.Sku })
      .ToListAsync(cancellationToken);

    var existingBySku = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
    foreach (var existingProduct in existingProducts)
    {
      var sku = existingProduct.Sku.Trim();
      if (sku.Length > 0)
      {
        existingBySku.TryAdd(sku, existingProduct.Id);
      }
    }

    var categories = await context.Categories
      .AsNoTracking()
      .ToListAsync(cancellationToken);

    var categoriesByName = new Dictionary<string, Category>(StringComparer.OrdinalIgnoreCase);
    foreach (var category in categories)
    {
      var categoryName = category.Name.Trim();
      if (categoryName.Length > 0)
      {
        categoriesByName.TryAdd(categoryName, category);
      }
    }

    var pending = new List<(PreparedProduct Prepared, Category Category, Product Entity)>();

    foreach (var prepared in preparedProducts)
    {
      if (existingBySku.TryGetValue(prepared.Sku, out var existingProductId))
      {
        skipped.Add(new ProductImportSkipped(
          prepared.Name,
          prepared.Sku,
          $"SKU already exists (ProductId={existingProductId}); existing record preserved"));
        continue;
      }

      if (!categoriesByName.TryGetValue(prepared.CategoryName, out var category))
      {
        throw new InvalidOperationException(
          $"Category '{prepared.CategoryName}' required by product '{prepared.Name}' " +
          $"({prepared.Sku}) was not found in the database.");
      }

      var entity = new Product
      {
        Name = prepared.Name,
        Brand = prepared.Brand,
        Price = prepared.Price,
        Image = prepared.Image,
        Images = prepared.Images,
        Description = prepared.Description,
        Tag = prepared.Tag,
        Sku = prepared.Sku,
        Weight = prepared.Weight,
        Colorway = prepared.Colorway,
        Spec = prepared.Spec,
        Theme = prepared.Theme,
        CategoryId = category.Id
      };

      context.Products.Add(entity);
      pending.Add((prepared, category, entity));
    }

    await context.SaveChangesAsync(cancellationToken);
    await transaction.CommitAsync(cancellationToken);

    var inserted = pending
      .Select(item => new ProductImportInserted(
        item.Entity.Id,
        item.Prepared.Name,
        item.Prepared.Sku,
        item.Category.Name,
        item.Category.Id,
        item.Prepared.Image))
      .ToList();

    return new ProductImportResult(inserted, skipped);
  }

  private static PreparedProduct PrepareProduct(SourceProduct sourceProduct, string publicAssetsRoot)
  {
    var sku = NormalizeSku(sourceProduct.Sku);
    if (sku.Length == 0)
    {
      throw new InvalidOperationException("A verified source product is missing its SKU.");
    }

    var name = RequireValue(sourceProduct.Name, "name", sku);
    var brand = RequireValue(sourceProduct.Brand, "brand", sku);
    var description = RequireValue(sourceProduct.Description, "description", sku);
    var categoryName = RequireValue(sourceProduct.Category, "category", sku).Trim();
    var tag = RequireValue(sourceProduct.Tag, "tag", sku);
    var weight = RequireValue(sourceProduct.Weight, "weight", sku);
    var colorway = RequireValue(sourceProduct.Colorway, "colorway", sku);
    var spec = RequireValue(sourceProduct.Spec, "spec", sku);
    var theme = RequireValue(sourceProduct.Theme, "theme", sku);

    if (sourceProduct.Price < 1m || sourceProduct.Price > 1_000_000m)
    {
      throw new InvalidOperationException(
        $"Product '{sku}' has an invalid price: {sourceProduct.Price}.");
    }

    if (!AllowedThemes.Contains(theme))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' has an unsupported theme '{theme}'.");
    }

    var image = RequireValue(sourceProduct.Image, "image", sku);
    ValidateAssetPath(image, publicAssetsRoot, sku, "image");

    var images = new List<string>();
    foreach (var sourceImage in sourceProduct.Images ?? [])
    {
      var imagePath = RequireValue(sourceImage, "images", sku);
      ValidateAssetPath(imagePath, publicAssetsRoot, sku, "images");
      images.Add(imagePath);
    }

    return new PreparedProduct(
      name,
      brand,
      sourceProduct.Price,
      image,
      images.ToArray(),
      description,
      categoryName,
      tag,
      sku,
      weight,
      colorway,
      spec,
      theme);
  }

  private static async Task<List<SourceProduct>> LoadSourceProductsAsync(
    string sourceFilePath,
    CancellationToken cancellationToken)
  {
    if (!File.Exists(sourceFilePath))
    {
      throw new FileNotFoundException(
        $"Source catalog file was not found: {sourceFilePath}",
        sourceFilePath);
    }

    await using var stream = File.OpenRead(sourceFilePath);
    var catalog = await JsonSerializer.DeserializeAsync<SourceCatalog>(
      stream,
      SourceJsonOptions,
      cancellationToken);

    if (catalog?.Products is null)
    {
      throw new InvalidOperationException(
        $"Source catalog '{sourceFilePath}' does not contain a products array.");
    }

    return catalog.Products;
  }

  private static void ValidateAssetPath(
    string path,
    string publicAssetsRoot,
    string sku,
    string fieldName)
  {
    if (path.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' contains embedded Base64 data in '{fieldName}'; only local asset paths are allowed.");
    }

    if (!path.StartsWith("/asset/products/", StringComparison.Ordinal))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' has an unsupported '{fieldName}' path '{path}'. " +
        "Expected a path under /asset/products/.");
    }

    var normalizedRoot = Path.GetFullPath(publicAssetsRoot);
    var rootPrefix = normalizedRoot.EndsWith(Path.DirectorySeparatorChar)
      ? normalizedRoot
      : normalizedRoot + Path.DirectorySeparatorChar;
    var relativePath = path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
    var fullPath = Path.GetFullPath(Path.Combine(normalizedRoot, relativePath));

    if (!fullPath.StartsWith(rootPrefix, StringComparison.Ordinal))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' has an invalid '{fieldName}' path '{path}'.");
    }

    if (!File.Exists(fullPath))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' references a missing '{fieldName}' asset: '{path}'.");
    }
  }

  private static async Task AcquireImportLockAsync(
    ApplicationDbContext context,
    CancellationToken cancellationToken)
  {
    var transaction = context.Database.CurrentTransaction
      ?? throw new InvalidOperationException(
        "A database transaction is required for product import locking.");

    var connection = context.Database.GetDbConnection();
    if (connection.State != ConnectionState.Open)
    {
      await connection.OpenAsync(cancellationToken);
    }

    await using var command = connection.CreateCommand();
    command.Transaction = transaction.GetDbTransaction();
    command.CommandText =
      "DECLARE @result int; " +
      "EXEC @result = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', " +
      "@LockOwner = 'Transaction', @LockTimeout = @timeout; " +
      "SELECT @result;";

    var resourceParameter = command.CreateParameter();
    resourceParameter.ParameterName = "@resource";
    resourceParameter.Value = ImportLockResource;
    command.Parameters.Add(resourceParameter);

    var timeoutParameter = command.CreateParameter();
    timeoutParameter.ParameterName = "@timeout";
    timeoutParameter.Value = ImportLockTimeoutMilliseconds;
    command.Parameters.Add(timeoutParameter);

    var lockResult = await command.ExecuteScalarAsync(cancellationToken);
    if (lockResult is not int result || result < 0)
    {
      throw new InvalidOperationException(
        "Unable to acquire the product import database lock. Another import may be in progress.");
    }
  }

  private static string RequireValue(string? value, string fieldName, string sku)
  {
    if (string.IsNullOrWhiteSpace(value))
    {
      throw new InvalidOperationException(
        $"Product '{sku}' is missing required field '{fieldName}'.");
    }

    return value;
  }

  private static string NormalizeSku(string? sku) => (sku ?? string.Empty).Trim();

  private static string FormatDisplayValue(string? value, string fallback) =>
    string.IsNullOrWhiteSpace(value) ? fallback : value.Trim();

  private sealed class SourceCatalog
  {
    public List<SourceProduct>? Products { get; set; }
  }

  private sealed class SourceProduct
  {
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Brand { get; set; }
    public decimal Price { get; set; }
    public string? Image { get; set; }
    public string[]? Images { get; set; }
    public string? Description { get; set; }
    public string? Category { get; set; }
    public string? Tag { get; set; }
    public string? Sku { get; set; }
    public string? Weight { get; set; }
    public string? Colorway { get; set; }
    public string? Spec { get; set; }
    public string? Theme { get; set; }
  }

  private sealed record PreparedProduct(
    string Name,
    string Brand,
    decimal Price,
    string Image,
    string[] Images,
    string Description,
    string CategoryName,
    string Tag,
    string Sku,
    string Weight,
    string Colorway,
    string Spec,
    string Theme);
}

using Microsoft.EntityFrameworkCore;

namespace SoleRaw.Api.Data;

public static class ProductImportCommand
{
  public static async Task RunAsync(
    IConfiguration configuration,
    string contentRootPath,
    string[] args,
    CancellationToken cancellationToken = default)
  {
    var connectionString = configuration.GetConnectionString("DefaultConnection");
    if (string.IsNullOrWhiteSpace(connectionString))
    {
      throw new InvalidOperationException(
        "ConnectionStrings:DefaultConnection is not configured. " +
        "Configure it through the same settings used by the API before running the product importer.");
    }

    var storeRoot = ResolveStoreRoot(contentRootPath);
    var sourceOption = GetOption(args, "--source");
    var sourcePath = string.IsNullOrWhiteSpace(sourceOption)
      ? Path.Combine(storeRoot, "db.json")
      : Path.GetFullPath(sourceOption);
    var publicAssetsRoot = Path.Combine(storeRoot, "public");

    var options = new DbContextOptionsBuilder<ApplicationDbContext>()
      .UseSqlServer(connectionString)
      .Options;

    await using var context = new ApplicationDbContext(options);
    var result = await ProductCatalogImporter.ImportAsync(
      context,
      sourcePath,
      publicAssetsRoot,
      cancellationToken);

    Console.WriteLine($"Product import completed from {sourcePath}");
    Console.WriteLine($"Inserted: {result.Inserted.Count}");
    foreach (var inserted in result.Inserted)
    {
      Console.WriteLine(
        $"  + ProductId={inserted.ProductId} | {inserted.Name} | {inserted.Sku} | " +
        $"Category={inserted.Category} (CategoryId={inserted.CategoryId}) | Image={inserted.Image}");
    }

    Console.WriteLine($"Skipped: {result.Skipped.Count}");
    foreach (var skipped in result.Skipped)
    {
      Console.WriteLine($"  - {skipped.Name} | {skipped.Sku} | {skipped.Reason}");
    }
  }

  private static string ResolveStoreRoot(string contentRootPath)
  {
    var searchStarts = new[]
    {
      contentRootPath,
      AppContext.BaseDirectory,
      Directory.GetCurrentDirectory()
    };

    foreach (var searchStart in searchStarts)
    {
      if (string.IsNullOrWhiteSpace(searchStart))
      {
        continue;
      }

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
      "Unable to locate the store root directory containing db.json and public/asset/products.");
  }

  private static bool IsStoreRoot(string path) =>
    File.Exists(Path.Combine(path, "db.json")) &&
    Directory.Exists(Path.Combine(path, "public", "asset", "products"));

  private static string? GetOption(string[] args, string optionName)
  {
    for (var index = 0; index < args.Length; index++)
    {
      var argument = args[index];
      if (string.Equals(argument, optionName, StringComparison.OrdinalIgnoreCase))
      {
        return index + 1 < args.Length ? args[index + 1] : null;
      }

      var prefix = optionName + "=";
      if (argument.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
      {
        return argument[prefix.Length..];
      }
    }

    return null;
  }
}

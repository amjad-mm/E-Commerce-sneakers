using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using SoleRaw.Api.Data;

namespace SoleRaw.Api.Tests;

public sealed class ProductImportDatabaseFixture : IAsyncLifetime
{
  private const string TestDatabasePrefix = "SoleRaw_Test_";
  private readonly string _databaseName = $"{TestDatabasePrefix}{Guid.NewGuid():N}";
  private SqlConnectionStringBuilder _baseConnectionBuilder = null!;
  private bool _databaseCreated;

  public DbContextOptions<ApplicationDbContext> DbContextOptions { get; private set; } = null!;

  public async Task InitializeAsync()
  {
    var apiProjectPath = ResolveApiProjectPath();
    var baseConnectionString = LoadBaseConnectionString(apiProjectPath);
    _baseConnectionBuilder = new SqlConnectionStringBuilder(baseConnectionString)
    {
      InitialCatalog = _databaseName
    };

    await CreateTestDatabaseAsync();

    DbContextOptions = new DbContextOptionsBuilder<ApplicationDbContext>()
      .UseSqlServer(_baseConnectionBuilder.ConnectionString)
      .Options;

    await using var dbContext = new ApplicationDbContext(DbContextOptions);
    await dbContext.Database.MigrateAsync();
  }

  public ApplicationDbContext CreateContext() => new(DbContextOptions);

  public async Task DisposeAsync()
  {
    if (!_databaseCreated || !_databaseName.StartsWith(TestDatabasePrefix, StringComparison.Ordinal))
    {
      return;
    }

    SqlConnection.ClearAllPools();

    var masterConnection = new SqlConnectionStringBuilder(_baseConnectionBuilder.ConnectionString)
    {
      InitialCatalog = "master"
    };

    await using var connection = new SqlConnection(masterConnection.ConnectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText =
      $"IF DB_ID(N'{_databaseName}') IS NOT NULL BEGIN " +
      $"ALTER DATABASE [{_databaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; " +
      $"DROP DATABASE [{_databaseName}]; END";
    await command.ExecuteNonQueryAsync();
    _databaseCreated = false;
  }

  private async Task CreateTestDatabaseAsync()
  {
    if (!_databaseName.StartsWith(TestDatabasePrefix, StringComparison.Ordinal))
    {
      throw new InvalidOperationException("Refusing to create a database without the isolated test prefix.");
    }

    var masterConnection = new SqlConnectionStringBuilder(_baseConnectionBuilder.ConnectionString)
    {
      InitialCatalog = "master"
    };

    await using var connection = new SqlConnection(masterConnection.ConnectionString);
    await connection.OpenAsync();
    await using var command = connection.CreateCommand();
    command.CommandText = $"CREATE DATABASE [{_databaseName}];";
    await command.ExecuteNonQueryAsync();
    _databaseCreated = true;
  }

  private static string LoadBaseConnectionString(string apiProjectPath)
  {
    var configuration = new ConfigurationBuilder()
      .SetBasePath(apiProjectPath)
      .AddJsonFile("appsettings.json", optional: true)
      .AddJsonFile("appsettings.Development.json", optional: true)
      .AddUserSecrets(typeof(Program).Assembly, optional: true)
      .AddEnvironmentVariables()
      .Build();

    var connectionString = configuration.GetConnectionString("DefaultConnection");
    if (string.IsNullOrWhiteSpace(connectionString))
    {
      throw new InvalidOperationException(
        "Configure ConnectionStrings:DefaultConnection via User Secrets or environment variables before running backend tests.");
    }

    return connectionString;
  }

  private static string ResolveApiProjectPath()
  {
    var directory = new DirectoryInfo(AppContext.BaseDirectory);
    while (directory is not null)
    {
      var candidate = Path.Combine(directory.FullName, "SoleRaw.Api");
      if (File.Exists(Path.Combine(candidate, "appsettings.json")))
      {
        return candidate;
      }

      directory = directory.Parent;
    }

    throw new InvalidOperationException("Unable to locate the SoleRaw.Api project directory for integration tests.");
  }
}

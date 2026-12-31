using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using SoleRaw.Api.Data;

namespace SoleRaw.Api.Tests;

public sealed class OrderApiFixture : IAsyncLifetime
{
  private const string TestDatabasePrefix = "SoleRaw_Test_";
  private readonly string _databaseName = $"{TestDatabasePrefix}{Guid.NewGuid():N}";
  private readonly Dictionary<string, string?> _previousEnvironment = new(StringComparer.Ordinal);
  private SqlConnectionStringBuilder _baseConnectionBuilder = null!;
  private string _apiProjectPath = string.Empty;
  private bool _databaseCreated;

  public WebApplicationFactory<Program> Factory { get; private set; } = null!;
  public HttpClient Client { get; private set; } = null!;

  public async Task InitializeAsync()
  {
    _apiProjectPath = ResolveApiProjectPath();
    var baseConnectionString = LoadBaseConnectionString(_apiProjectPath);
    _baseConnectionBuilder = new SqlConnectionStringBuilder(baseConnectionString)
    {
      InitialCatalog = _databaseName
    };

    await CreateTestDatabaseAsync();

    var testConnectionString = _baseConnectionBuilder.ConnectionString;
    var options = new DbContextOptionsBuilder<ApplicationDbContext>()
      .UseSqlServer(testConnectionString)
      .Options;

    await using (var dbContext = new ApplicationDbContext(options))
    {
      await dbContext.Database.MigrateAsync();
    }

    SetEnvironment("ConnectionStrings__DefaultConnection", testConnectionString);
    SetEnvironment("Jwt__SigningKey", Convert.ToBase64String(RandomNumberGenerator.GetBytes(64)));
    SetEnvironment("Jwt__Issuer", "SoleRaw.Api.Tests");
    SetEnvironment("Jwt__Audience", "SoleRaw.Client.Tests");
    SetEnvironment("Jwt__AccessTokenMinutes", "30");
    SetEnvironment("AdminSeed__Email", string.Empty);
    SetEnvironment("AdminSeed__Password", string.Empty);
    SetEnvironment("AdminSeed__Name", string.Empty);
    SetEnvironment("ASPNETCORE_ENVIRONMENT", "Testing");
    SetEnvironment("DOTNET_ENVIRONMENT", "Testing");

    Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
    {
      builder.UseContentRoot(_apiProjectPath);
      builder.UseEnvironment("Testing");
    });

    Client = Factory.CreateClient(new WebApplicationFactoryClientOptions
    {
      BaseAddress = new Uri("https://localhost")
    });
  }

  public async Task DisposeAsync()
  {
    try
    {
      Client?.Dispose();
      if (Factory is not null)
      {
        await Factory.DisposeAsync();
      }
    }
    finally
    {
      try
      {
        await DropTestDatabaseAsync();
      }
      finally
      {
        RestoreEnvironment();
      }
    }
  }

  public HttpClient CreateAuthenticatedClient(string accessToken)
  {
    var client = Factory.CreateClient(new WebApplicationFactoryClientOptions
    {
      BaseAddress = new Uri("https://localhost")
    });
    client.DefaultRequestHeaders.Authorization =
      new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", accessToken);
    return client;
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

  private async Task DropTestDatabaseAsync()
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

  private void SetEnvironment(string key, string value)
  {
    if (!_previousEnvironment.ContainsKey(key))
    {
      _previousEnvironment[key] = Environment.GetEnvironmentVariable(key);
    }

    Environment.SetEnvironmentVariable(key, value);
  }

  private void RestoreEnvironment()
  {
    foreach (var pair in _previousEnvironment)
    {
      Environment.SetEnvironmentVariable(pair.Key, pair.Value);
    }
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

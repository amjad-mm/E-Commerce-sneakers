using Microsoft.AspNetCore.Identity;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;

namespace SoleRaw.Api.Data;

public class IdentitySeedHostedService : IHostedService
{
  private readonly IServiceScopeFactory _scopeFactory;
  private readonly IConfiguration _configuration;
  private readonly ILogger<IdentitySeedHostedService> _logger;

  public IdentitySeedHostedService(
    IServiceScopeFactory scopeFactory,
    IConfiguration configuration,
    ILogger<IdentitySeedHostedService> logger)
  {
    _scopeFactory = scopeFactory;
    _configuration = configuration;
    _logger = logger;
  }

  public async Task StartAsync(CancellationToken cancellationToken)
  {
    using var scope = _scopeFactory.CreateScope();
    var roleManager = scope.ServiceProvider.GetRequiredService<RoleManager<IdentityRole<int>>>();

    foreach (var roleName in AppRoles.All)
    {
      if (await roleManager.RoleExistsAsync(roleName))
      {
        continue;
      }

      var roleResult = await roleManager.CreateAsync(new IdentityRole<int>(roleName));
      if (!roleResult.Succeeded)
      {
        var errors = string.Join("; ", roleResult.Errors.Select(error => error.Description));
        throw new InvalidOperationException($"Unable to create identity role '{roleName}': {errors}");
      }
    }

    var email = _configuration["AdminSeed:Email"]?.Trim();
    var password = _configuration["AdminSeed:Password"];
    var name = _configuration["AdminSeed:Name"]?.Trim();

    if (string.IsNullOrWhiteSpace(email) && string.IsNullOrWhiteSpace(password))
    {
      _logger.LogInformation("Admin bootstrap is not configured; skipping initial administrator creation.");
      return;
    }

    if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(password))
    {
      throw new InvalidOperationException("AdminSeed:Email and AdminSeed:Password must be configured together.");
    }

    var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
    var existingAdmins = await userManager.GetUsersInRoleAsync(AppRoles.Admin);
    if (existingAdmins.Count > 0)
    {
      _logger.LogInformation("An administrator account already exists; skipping admin bootstrap.");
      return;
    }

    var normalizedEmail = email.ToLowerInvariant();
    var existingUser = await userManager.FindByEmailAsync(normalizedEmail);
    if (existingUser is not null)
    {
      var promoteResult = await userManager.AddToRoleAsync(existingUser, AppRoles.Admin);
      if (!promoteResult.Succeeded)
      {
        var errors = string.Join("; ", promoteResult.Errors.Select(error => error.Description));
        throw new InvalidOperationException($"Unable to promote configured bootstrap account to administrator: {errors}");
      }

      _logger.LogInformation("Promoted configured bootstrap account {Email} to administrator.", normalizedEmail);
      return;
    }

    var admin = new ApplicationUser
    {
      Name = string.IsNullOrWhiteSpace(name) ? "Administrator" : name,
      Email = normalizedEmail,
      UserName = normalizedEmail,
      EmailConfirmed = true,
      IsBlocked = false,
      CreatedAt = DateTime.UtcNow
    };

    var createResult = await userManager.CreateAsync(admin, password);
    if (!createResult.Succeeded)
    {
      var errors = string.Join("; ", createResult.Errors.Select(error => error.Description));
      throw new InvalidOperationException($"Unable to create initial administrator account: {errors}");
    }

    var addRoleResult = await userManager.AddToRoleAsync(admin, AppRoles.Admin);
    if (!addRoleResult.Succeeded)
    {
      await userManager.DeleteAsync(admin);
      var errors = string.Join("; ", addRoleResult.Errors.Select(error => error.Description));
      throw new InvalidOperationException($"Unable to assign administrator role to bootstrap account: {errors}");
    }

    _logger.LogInformation("Initial administrator account {Email} created from bootstrap configuration.", normalizedEmail);
  }

  public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}

using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using SoleRaw.Api.Data;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

var importProductsRequested = args.Any(arg =>
  string.Equals(arg, "--import-products", StringComparison.OrdinalIgnoreCase));
var webArgs = importProductsRequested
  ? args.Where(arg => !string.Equals(arg, "--import-products", StringComparison.OrdinalIgnoreCase)).ToArray()
  : args;

var builder = WebApplication.CreateBuilder(webArgs);

if (importProductsRequested)
{
  await ProductImportCommand.RunAsync(builder.Configuration, builder.Environment.ContentRootPath, webArgs);
  return;
}

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
  ?? throw new InvalidOperationException("ConnectionStrings:DefaultConnection is not configured.");

var jwtOptions = builder.Configuration.GetSection(JwtOptions.SectionName).Get<JwtOptions>()
  ?? throw new InvalidOperationException("Jwt configuration is missing.");

if (string.IsNullOrWhiteSpace(jwtOptions.Issuer) || string.IsNullOrWhiteSpace(jwtOptions.Audience))
{
  throw new InvalidOperationException("Jwt:Issuer and Jwt:Audience must be configured.");
}

if (string.IsNullOrWhiteSpace(jwtOptions.SigningKey) ||
    Encoding.UTF8.GetByteCount(jwtOptions.SigningKey) < 32)
{
  throw new InvalidOperationException("Jwt:SigningKey must be configured with at least 32 UTF-8 bytes via User Secrets or environment variables.");
}

if (jwtOptions.AccessTokenMinutes is < 1 or > 1440)
{
  throw new InvalidOperationException("Jwt:AccessTokenMinutes must be between 1 and 1440.");
}

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddHttpContextAccessor();
builder.Services.AddRateLimiter(options =>
{
  options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
  options.AddPolicy("auth", httpContext =>
    RateLimitPartition.GetFixedWindowLimiter(
      partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
      factory: _ => new FixedWindowRateLimiterOptions
      {
        PermitLimit = 20,
        Window = TimeSpan.FromMinutes(1),
        QueueLimit = 0,
        AutoReplenishment = true
      }));

  options.OnRejected = async (context, cancellationToken) =>
  {
    context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
    context.HttpContext.Response.ContentType = "application/problem+json";
    await context.HttpContext.Response.WriteAsJsonAsync(new ProblemDetails
    {
      Status = StatusCodes.Status429TooManyRequests,
      Title = "Too many requests",
      Detail = "Too many authentication attempts. Please try again later.",
      Extensions = { ["code"] = "RATE_LIMITED" }
    }, options: null, contentType: "application/problem+json", cancellationToken: cancellationToken);
  };
});

// CORS configuration. Local development defaults to the Angular dev server;
// deployed environments provide allowed origins through configuration.
var allowedOrigins = (builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [])
  .Select(origin => origin.Trim().TrimEnd('/'))
  .Where(origin => !string.IsNullOrWhiteSpace(origin))
  .Distinct(StringComparer.OrdinalIgnoreCase)
  .ToArray();

if (allowedOrigins.Length == 0 && builder.Environment.IsDevelopment())
{
  allowedOrigins = ["http://localhost:4200"];
}

builder.Services.AddCors(options =>
{
  options.AddPolicy("AngularClient", policy =>
  {
    if (allowedOrigins.Length > 0)
    {
      policy
        .WithOrigins(allowedOrigins)
        .AllowAnyHeader()
        .AllowAnyMethod();
    }
  });
});

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
  options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
  options.KnownIPNetworks.Clear();
  options.KnownProxies.Clear();
});

builder.Services.AddDbContext<ApplicationDbContext>(options =>
  options.UseSqlServer(connectionString)
);

builder.Services.Configure<JwtOptions>(builder.Configuration.GetSection(JwtOptions.SectionName));

builder.Services
  .AddIdentityCore<ApplicationUser>(options =>
  {
    options.Password.RequiredLength = 8;
    options.Password.RequireLowercase = true;
    options.Password.RequireUppercase = true;
    options.Password.RequireDigit = true;
    options.Password.RequireNonAlphanumeric = true;
    options.Password.RequiredUniqueChars = 1;

    options.User.RequireUniqueEmail = true;
    options.User.AllowedUserNameCharacters =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._@+!#$%&'*/=?^`{|}~";

    options.Lockout.AllowedForNewUsers = true;
    options.Lockout.MaxFailedAccessAttempts = 5;
    options.Lockout.DefaultLockoutTimeSpan = TimeSpan.FromMinutes(15);

    options.SignIn.RequireConfirmedAccount = false;
    options.SignIn.RequireConfirmedEmail = false;
  })
  .AddRoles<IdentityRole<int>>()
  .AddEntityFrameworkStores<ApplicationDbContext>()
  .AddSignInManager()
  .AddDefaultTokenProviders();

var signingKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.SigningKey));

builder.Services
  .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
  .AddJwtBearer(options =>
  {
    options.MapInboundClaims = false;
    options.TokenValidationParameters = new TokenValidationParameters
    {
      ValidateIssuer = true,
      ValidIssuer = jwtOptions.Issuer,
      ValidateAudience = true,
      ValidAudience = jwtOptions.Audience,
      ValidateIssuerSigningKey = true,
      IssuerSigningKey = signingKey,
      ValidateLifetime = true,
      RequireExpirationTime = true,
      ClockSkew = TimeSpan.FromSeconds(30),
      NameClaimType = AuthClaimTypes.Name,
      RoleClaimType = AuthClaimTypes.Role
    };

    options.Events = new JwtBearerEvents
    {
      OnChallenge = async context =>
      {
        context.HandleResponse();
        if (context.Response.HasStarted)
        {
          return;
        }

        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        context.Response.ContentType = "application/problem+json";
        await context.Response.WriteAsJsonAsync(new ProblemDetails
        {
          Status = StatusCodes.Status401Unauthorized,
          Title = "Unauthorized",
          Detail = "Authentication is required and the access token is missing, invalid, expired, or revoked.",
          Extensions = { ["code"] = "UNAUTHORIZED" }
        }, options: null, contentType: "application/problem+json", cancellationToken: context.HttpContext.RequestAborted);
      },
      OnForbidden = async context =>
      {
        if (context.Response.HasStarted)
        {
          return;
        }

        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        context.Response.ContentType = "application/problem+json";
        await context.Response.WriteAsJsonAsync(new ProblemDetails
        {
          Status = StatusCodes.Status403Forbidden,
          Title = "Forbidden",
          Detail = "You do not have permission to perform this action.",
          Extensions = { ["code"] = "FORBIDDEN" }
        }, options: null, contentType: "application/problem+json", cancellationToken: context.HttpContext.RequestAborted);
      },
      OnTokenValidated = async context =>
      {
        var principal = context.Principal;
        var subject = principal?.FindFirst(JwtRegisteredClaimNames.Sub)?.Value;

        if (!int.TryParse(subject, NumberStyles.Integer, CultureInfo.InvariantCulture, out var userId))
        {
          context.Fail("Invalid token subject.");
          return;
        }

        var userManager = context.HttpContext.RequestServices.GetRequiredService<UserManager<ApplicationUser>>();
        var user = await userManager.FindByIdAsync(userId.ToString(CultureInfo.InvariantCulture));

        if (user is null || user.IsBlocked)
        {
          context.Fail("Account is unavailable.");
          return;
        }

        var tokenSecurityStamp = principal?.FindFirst(AuthClaimTypes.SecurityStamp)?.Value;
        var currentSecurityStamp = await userManager.GetSecurityStampAsync(user);

        if (string.IsNullOrWhiteSpace(tokenSecurityStamp) ||
            !string.Equals(tokenSecurityStamp, currentSecurityStamp, StringComparison.Ordinal))
        {
          context.Fail("Token has been revoked.");
        }
      }
    };
  });

builder.Services.AddAuthorization(options =>
{
  options.AddPolicy("CustomerOrAdmin", policy => policy.RequireAuthenticatedUser());
  options.AddPolicy("AdminOnly", policy => policy.RequireRole(AppRoles.Admin));
});

builder.Services.AddScoped<ICurrentUserService, CurrentUserService>();
builder.Services.AddScoped<IJwtTokenService, JwtTokenService>();
builder.Services.AddScoped<IUserAccountService, UserAccountService>();
builder.Services.AddScoped<ICartService, CartService>();
builder.Services.AddScoped<IWishlistService, WishlistService>();
builder.Services.AddScoped<IAddressService, AddressService>();
builder.Services.AddScoped<IOrderService, OrderService>();
builder.Services.AddHostedService<IdentitySeedHostedService>();

var enforceHttps = builder.Configuration.GetValue<bool?>("HttpsRedirection:Enabled")
  ?? !builder.Environment.IsProduction();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
  app.MapOpenApi();
}

app.UseForwardedHeaders();
if (enforceHttps)
{
  app.UseHttpsRedirection();
}

app.UseRouting();

// Enable CORS
app.UseCors("AngularClient");

app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.MapGet("/health", () => Results.Ok(new { status = "ok" })).AllowAnonymous();
app.MapGet("/health/ready", async (ApplicationDbContext db, CancellationToken cancellationToken) =>
{
  try
  {
    return await db.Database.CanConnectAsync(cancellationToken)
      ? Results.Ok(new { status = "ready" })
      : Results.Json(new { status = "not-ready" }, statusCode: StatusCodes.Status503ServiceUnavailable);
  }
  catch
  {
    return Results.Json(new { status = "not-ready" }, statusCode: StatusCodes.Status503ServiceUnavailable);
  }
}).AllowAnonymous();

app.Run();

public partial class Program { }

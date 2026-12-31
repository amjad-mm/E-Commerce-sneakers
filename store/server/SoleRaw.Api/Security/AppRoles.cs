namespace SoleRaw.Api.Security;

public static class AppRoles
{
  public const string Customer = "Customer";
  public const string Admin = "Admin";

  public static readonly string[] All = [Customer, Admin];

  public static string ToClientRole(IEnumerable<string> roles)
  {
    return roles.Contains(Admin, StringComparer.OrdinalIgnoreCase) ? "admin" : "customer";
  }
}

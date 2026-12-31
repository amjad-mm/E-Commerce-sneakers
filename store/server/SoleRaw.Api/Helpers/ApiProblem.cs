using Microsoft.AspNetCore.Mvc;

namespace SoleRaw.Api.Helpers;

public static class ApiProblem
{
  public static ObjectResult Create(
    int statusCode,
    string code,
    string title,
    string detail,
    IDictionary<string, object?>? extensions = null)
  {
    var problem = new ProblemDetails
    {
      Status = statusCode,
      Title = title,
      Detail = detail
    };

    problem.Extensions["code"] = code;

    if (extensions is not null)
    {
      foreach (var extension in extensions)
      {
        problem.Extensions[extension.Key] = extension.Value;
      }
    }

    return new ObjectResult(problem)
    {
      StatusCode = statusCode,
      ContentTypes = { "application/problem+json" }
    };
  }
}

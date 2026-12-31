using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SoleRaw.Api.Data;
using SoleRaw.Api.DTOs;
using SoleRaw.Api.Models;
using SoleRaw.Api.Security;
using SoleRaw.Api.Services;

namespace SoleRaw.Api.Tests;

public sealed class OrderApiTests : IClassFixture<OrderApiFixture>
{
  private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
  private readonly OrderApiFixture _fixture;

  public OrderApiTests(OrderApiFixture fixture)
  {
    _fixture = fixture;
  }

  [Fact]
  public async Task CreateOrder_PersistsOrderAndSnapshots_ThenClearsCart()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(4000m, "Archive Runner", "P7-001");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Phase Seven Customer");
    await AddToCartAsync(client, product.Id, 2);

    var response = await PostOrderAsync(client, new
    {
      addressId = address.Id,
      paymentMethod = "upi",
      idempotencyKey = Guid.NewGuid().ToString("N"),
      userId = 999999,
      total = 1m,
      items = new[] { new { productId = product.Id, unitPrice = 1m } }
    });

    Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    var created = await ReadAsync<OrderResponseDto>(response);

    Assert.StartsWith("ORD-", created.Id);
    Assert.Equal(created.Id, created.OrderNumber);
    Assert.Equal(user.Email, created.UserEmail);
    Assert.Equal(address.FullName, created.CustomerName);
    Assert.Equal(address.PhoneNumber, created.Phone);
    Assert.Contains(address.AddressLine1, created.DeliveryAddress);
    Assert.Equal(address.City, created.City);
    Assert.Equal(address.State, created.State);
    Assert.Equal(address.PostalCode, created.Pincode);
    Assert.Equal("upi", created.PaymentMethod);
    Assert.Equal(OrderPaymentStatuses.Pending, created.PaymentStatus);
    Assert.Equal(OrderStatuses.Placed, created.Status);
    Assert.Equal(8000m, created.Subtotal);
    Assert.Equal(250m, created.ShippingCharge);
    Assert.Equal(8250m, created.Total);

    var item = Assert.Single(created.Items);
    Assert.Equal(product.Id, item.ProductId);
    Assert.Equal(product.Name, item.ProductName);
    Assert.Equal(product.Sku, item.Sku);
    Assert.Equal(4000m, item.UnitPrice);
    Assert.Equal(2, item.Quantity);
    Assert.Equal(8000m, item.LineTotal);
    Assert.Equal(4000m, item.Product.Price);

    await using (var scope = _fixture.Factory.Services.CreateAsyncScope())
    {
      var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
      var stored = await db.Orders
        .Include(order => order.Items)
        .SingleAsync(order => order.OrderNumber == created.Id);

      Assert.Equal(user.Id, stored.UserId);
      Assert.Equal(address.City, stored.City);
      Assert.Equal(address.PostalCode, stored.PostalCode);
      Assert.Equal(250m, stored.ShippingCharge);
      Assert.Equal(8250m, stored.TotalAmount);
      Assert.Equal(OrderPaymentStatuses.Pending, stored.PaymentStatus);
      Assert.Equal(product.Id, stored.Items.Single().ProductId);
      Assert.Equal(product.Name, stored.Items.Single().ProductName);
      Assert.Equal(product.Sku, stored.Items.Single().Sku);

      var cartItemCount = await db.CartItems
        .Where(cartItem => cartItem.Cart.UserId == user.Id)
        .CountAsync();
      Assert.Equal(0, cartItemCount);
    }

    var cartResponse = await client.GetAsync("/api/cart");
    cartResponse.EnsureSuccessStatusCode();
    var cart = await ReadAsync<CartResponseDto>(cartResponse);
    Assert.Empty(cart.Items);
    Assert.Equal(0, cart.TotalQuantity);
  }

  [Fact]
  public async Task CreateOrder_RecalculatesPricesOnServer_AndAppliesFreeShippingThreshold()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(1000m, "Price Test Runner", "P7-PRICE");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Server Pricing");
    await AddToCartAsync(client, product.Id, 2);

    await using (var scope = _fixture.Factory.Services.CreateAsyncScope())
    {
      var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
      var storedProduct = await db.Products.SingleAsync(item => item.Id == product.Id);
      storedProduct.Price = 6000m;
      await db.SaveChangesAsync();
    }

    var response = await PostOrderAsync(client, new
    {
      addressId = address.Id,
      paymentMethod = "card",
      unitPrice = 1m,
      subtotal = 1m,
      total = 2m
    });

    Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    var created = await ReadAsync<OrderResponseDto>(response);
    var item = Assert.Single(created.Items);

    Assert.Equal(6000m, item.UnitPrice);
    Assert.Equal(12000m, item.LineTotal);
    Assert.Equal(12000m, created.Subtotal);
    Assert.Equal(0m, created.ShippingCharge);
    Assert.Equal(12000m, created.Total);
  }

  [Fact]
  public async Task CreateOrder_RejectsEmptyCart_WithoutCreatingOrder()
  {
    var user = await CreateUserAsync();
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Empty Cart");

    var response = await PostOrderAsync(client, new
    {
      addressId = address.Id,
      paymentMethod = "upi"
    });

    await AssertProblemAsync(response, HttpStatusCode.BadRequest, "CART_EMPTY");

    await using var scope = _fixture.Factory.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    Assert.False(await db.Orders.AnyAsync(order => order.UserId == user.Id));
  }

  [Fact]
  public async Task CreateOrder_RejectsForeignSavedAddress_AndPreservesCart()
  {
    var addressOwner = await CreateUserAsync();
    var attacker = await CreateUserAsync();
    var product = await CreateProductAsync(2500m, "Ownership Runner", "P7-OWN");
    using var ownerClient = _fixture.CreateAuthenticatedClient(addressOwner.Token);
    using var attackerClient = _fixture.CreateAuthenticatedClient(attacker.Token);
    var foreignAddress = await CreateAddressAsync(ownerClient, "Foreign Owner");
    await AddToCartAsync(attackerClient, product.Id, 1);

    var response = await PostOrderAsync(attackerClient, new
    {
      addressId = foreignAddress.Id,
      paymentMethod = "upi"
    });

    await AssertProblemAsync(response, HttpStatusCode.NotFound, "ADDRESS_NOT_FOUND");

    await using (var scope = _fixture.Factory.Services.CreateAsyncScope())
    {
      var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
      Assert.False(await db.Orders.AnyAsync(order => order.UserId == attacker.Id));
    }

    var cart = await ReadAsync<CartResponseDto>(await attackerClient.GetAsync("/api/cart"));
    Assert.Single(cart.Items);
  }

  [Fact]
  public async Task CreateOrder_ManualAddress_IsValidatedAndPersistedWithoutSavingAddressBook()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(1500m, "Manual Address Runner", "P7-MAN");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    await AddToCartAsync(client, product.Id, 1);

    var response = await PostOrderAsync(client, new
    {
      paymentMethod = "cash-on-delivery",
      manualAddress = new
      {
        fullName = "Manual Customer",
        phoneNumber = "9876543210",
        addressLine1 = "77 Manual Street",
        addressLine2 = "Floor 2",
        landmark = "Near Station",
        city = "Mumbai",
        state = "Maharashtra",
        postalCode = "400001",
        country = "India"
      }
    });

    Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    var created = await ReadAsync<OrderResponseDto>(response);
    Assert.Equal("Manual Customer", created.CustomerName);
    Assert.Contains("77 Manual Street", created.DeliveryAddress);
    Assert.Contains("Floor 2", created.DeliveryAddress);
    Assert.Equal("Mumbai", created.City);
    Assert.Equal("400001", created.Pincode);
    Assert.Equal(1750m, created.Total);

    await using var scope = _fixture.Factory.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    Assert.False(await db.CustomerAddresses.AnyAsync(address => address.UserId == user.Id));
    var stored = await db.Orders.SingleAsync(order => order.OrderNumber == created.Id);
    Assert.Equal(user.Id, stored.UserId);
    Assert.Equal("77 Manual Street", stored.AddressLine1);
    Assert.Equal("Floor 2", stored.AddressLine2);
    Assert.Equal("Near Station", stored.Landmark);
  }

  [Fact]
  public async Task CreateOrder_InvalidRequests_Return400AndLeaveCartIntact()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(1200m, "Validation Runner", "P7-VAL");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Validation Customer");
    await AddToCartAsync(client, product.Id, 1);

    await AssertProblemAsync(
      await PostOrderAsync(client, new { paymentMethod = "upi" }),
      HttpStatusCode.BadRequest,
      "ADDRESS_REQUIRED");

    await AssertProblemAsync(
      await PostOrderAsync(client, new
      {
        addressId = address.Id,
        paymentMethod = "upi",
        manualAddress = new
        {
          fullName = "Both Addresses",
          phoneNumber = "9876543210",
          addressLine1 = "1 Both Street",
          city = "Mumbai",
          state = "MH",
          postalCode = "400001",
          country = "India"
        }
      }),
      HttpStatusCode.BadRequest,
      "INVALID_ORDER_REQUEST");

    var invalidManual = await PostOrderAsync(client, new
    {
      paymentMethod = "upi",
      manualAddress = new
      {
        fullName = "Invalid Postal",
        phoneNumber = "9876543210",
        addressLine1 = "1 Invalid Street",
        city = "Mumbai",
        state = "MH",
        postalCode = "12",
        country = "India"
      }
    });
    Assert.Equal(HttpStatusCode.BadRequest, invalidManual.StatusCode);

    var invalidPayment = await PostOrderAsync(client, new
    {
      addressId = address.Id,
      paymentMethod = "crypto"
    });
    Assert.Equal(HttpStatusCode.BadRequest, invalidPayment.StatusCode);

    await AssertProblemAsync(
      await PostOrderAsync(client, new { addressId = 999999, paymentMethod = "upi" }),
      HttpStatusCode.NotFound,
      "ADDRESS_NOT_FOUND");

    var cart = await ReadAsync<CartResponseDto>(await client.GetAsync("/api/cart"));
    Assert.Single(cart.Items);
  }

  [Fact]
  public async Task CreateOrder_IdempotencyKey_PreventsDuplicateOrdersUnderConcurrency()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(3200m, "Idempotent Runner", "P7-IDEM");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    using var concurrentClient = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Idempotent Customer");
    await AddToCartAsync(client, product.Id, 1);

    var idempotencyKey = Guid.NewGuid().ToString("N");
    var body = new
    {
      addressId = address.Id,
      paymentMethod = "upi"
    };

    var firstRequest = CreateOrderRequest(body, idempotencyKey);
    var secondRequest = CreateOrderRequest(body, idempotencyKey);
    var responses = await Task.WhenAll(
      client.SendAsync(firstRequest),
      concurrentClient.SendAsync(secondRequest));

    Assert.All(responses, response => Assert.Equal(HttpStatusCode.Created, response.StatusCode));
    var firstOrder = await ReadAsync<OrderResponseDto>(responses[0]);
    var secondOrder = await ReadAsync<OrderResponseDto>(responses[1]);
    Assert.Equal(firstOrder.Id, secondOrder.Id);

    await using var scope = _fixture.Factory.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    Assert.Equal(1, await db.Orders.CountAsync(order => order.UserId == user.Id));
  }

  [Fact]
  public async Task CreateOrder_RepeatedSubmissionWithoutKey_RejectsSecondRequestAsEmptyCart()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(2100m, "Duplicate Runner", "P7-DUP");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Duplicate Customer");
    await AddToCartAsync(client, product.Id, 1);

    var body = new
    {
      addressId = address.Id,
      paymentMethod = "upi"
    };

    var first = await PostOrderAsync(client, body);
    Assert.Equal(HttpStatusCode.Created, first.StatusCode);
    var second = await PostOrderAsync(client, body);
    await AssertProblemAsync(second, HttpStatusCode.BadRequest, "CART_EMPTY");

    await using var scope = _fixture.Factory.Services.CreateAsyncScope();
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    Assert.Equal(1, await db.Orders.CountAsync(order => order.UserId == user.Id));
  }

  [Fact]
  public async Task GetOrders_PaginatesNewestFirst_AndOnlyReturnsAuthenticatedCustomersOrders()
  {
    var firstUser = await CreateUserAsync();
    var secondUser = await CreateUserAsync();
    var firstProduct = await CreateProductAsync(1000m, "History Runner One", "P7-HIST1");
    var secondProduct = await CreateProductAsync(2000m, "History Runner Two", "P7-HIST2");
    var foreignProduct = await CreateProductAsync(3000m, "History Runner Three", "P7-HIST3");
    using var firstClient = _fixture.CreateAuthenticatedClient(firstUser.Token);
    using var secondClient = _fixture.CreateAuthenticatedClient(secondUser.Token);
    var firstAddress = await CreateAddressAsync(firstClient, "History Customer One");
    var secondAddress = await CreateAddressAsync(secondClient, "History Customer Two");

    await AddToCartAsync(firstClient, firstProduct.Id, 1);
    var olderOrder = await ReadAsync<OrderResponseDto>(
      await PostOrderAsync(firstClient, new { addressId = firstAddress.Id, paymentMethod = "upi" }));
    await AddToCartAsync(firstClient, secondProduct.Id, 1);
    var newerOrder = await ReadAsync<OrderResponseDto>(
      await PostOrderAsync(firstClient, new { addressId = firstAddress.Id, paymentMethod = "card" }));

    await AddToCartAsync(secondClient, foreignProduct.Id, 1);
    var secondUserOrder = await ReadAsync<OrderResponseDto>(
      await PostOrderAsync(secondClient, new { addressId = secondAddress.Id, paymentMethod = "upi" }));

    var firstPage = await ReadAsync<PagedOrdersResponseDto>(
      await firstClient.GetAsync("/api/orders?page=1&pageSize=1"));
    Assert.Equal(1, firstPage.Page);
    Assert.Equal(1, firstPage.PageSize);
    Assert.Equal(2, firstPage.TotalCount);
    Assert.Equal(2, firstPage.TotalPages);
    Assert.False(firstPage.HasPreviousPage);
    Assert.True(firstPage.HasNextPage);
    var newest = Assert.Single(firstPage.Items);
    Assert.Equal(newerOrder.Id, newest.Id);

    var secondPage = await ReadAsync<PagedOrdersResponseDto>(
      await firstClient.GetAsync("/api/orders?page=2&pageSize=1"));
    Assert.True(secondPage.HasPreviousPage);
    Assert.False(secondPage.HasNextPage);
    var older = Assert.Single(secondPage.Items);
    Assert.Equal(olderOrder.Id, older.Id);

    var secondUserHistory = await ReadAsync<PagedOrdersResponseDto>(
      await secondClient.GetAsync("/api/orders"));
    Assert.Equal(1, secondUserHistory.TotalCount);
    Assert.Equal(secondUserOrder.Id, Assert.Single(secondUserHistory.Items).Id);
    Assert.DoesNotContain(secondUserHistory.Items, order => order.Id == newerOrder.Id);

    await AssertProblemAsync(
      await firstClient.GetAsync("/api/orders?page=0"),
      HttpStatusCode.BadRequest,
      "INVALID_PAGINATION");
    await AssertProblemAsync(
      await firstClient.GetAsync("/api/orders?pageSize=51"),
      HttpStatusCode.BadRequest,
      "INVALID_PAGINATION");
  }

  [Fact]
  public async Task GetOrder_ReturnsOnlyOwnOrder_AndHidesForeignOrders()
  {
    var owner = await CreateUserAsync();
    var otherUser = await CreateUserAsync();
    var product = await CreateProductAsync(1800m, "Ownership Detail Runner", "P7-DET");
    using var ownerClient = _fixture.CreateAuthenticatedClient(owner.Token);
    using var otherClient = _fixture.CreateAuthenticatedClient(otherUser.Token);
    var address = await CreateAddressAsync(ownerClient, "Detail Owner");
    await AddToCartAsync(ownerClient, product.Id, 1);
    var created = await ReadAsync<OrderResponseDto>(
      await PostOrderAsync(ownerClient, new { addressId = address.Id, paymentMethod = "upi" }));

    var ownResponse = await ownerClient.GetAsync($"/api/orders/{created.Id}");
    Assert.Equal(HttpStatusCode.OK, ownResponse.StatusCode);
    var ownOrder = await ReadAsync<OrderResponseDto>(ownResponse);
    Assert.Equal(created.Id, ownOrder.Id);

    await AssertProblemAsync(
      await otherClient.GetAsync($"/api/orders/{created.Id}"),
      HttpStatusCode.NotFound,
      "ORDER_NOT_FOUND");

    await AssertProblemAsync(
      await otherClient.GetAsync("/api/orders/ORD-NOT-FOUND"),
      HttpStatusCode.NotFound,
      "ORDER_NOT_FOUND");
  }

  [Fact]
  public async Task OrderSnapshots_SurviveAddressAndProductChangesOrDeletion()
  {
    var user = await CreateUserAsync();
    var product = await CreateProductAsync(5500m, "Snapshot Runner", "P7-SNAP");
    using var client = _fixture.CreateAuthenticatedClient(user.Token);
    var address = await CreateAddressAsync(client, "Original Snapshot Customer");
    await AddToCartAsync(client, product.Id, 1);
    var created = await ReadAsync<OrderResponseDto>(
      await PostOrderAsync(client, new { addressId = address.Id, paymentMethod = "upi" }));

    var updateAddressResponse = await client.PutAsJsonAsync($"/api/addresses/{address.Id}", new
    {
      fullName = "Changed Customer",
      phoneNumber = "9000000000",
      addressLine1 = "999 Changed Street",
      addressLine2 = (string?)null,
      landmark = (string?)null,
      city = "Pune",
      state = "Maharashtra",
      postalCode = "411001",
      country = "India",
      addressType = "Work",
      isDefault = true
    });
    updateAddressResponse.EnsureSuccessStatusCode();
    var deleteAddressResponse = await client.DeleteAsync($"/api/addresses/{address.Id}");
    Assert.Equal(HttpStatusCode.NoContent, deleteAddressResponse.StatusCode);

    await using (var scope = _fixture.Factory.Services.CreateAsyncScope())
    {
      var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
      var storedProduct = await db.Products.SingleAsync(item => item.Id == product.Id);
      storedProduct.Name = "Changed Product Name";
      storedProduct.Price = 9999m;
      await db.SaveChangesAsync();
      await db.Products.Where(item => item.Id == product.Id).ExecuteDeleteAsync();
    }

    var response = await client.GetAsync($"/api/orders/{created.Id}");
    Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    var order = await ReadAsync<OrderResponseDto>(response);
    var item = Assert.Single(order.Items);

    Assert.Equal("Original Snapshot Customer", order.CustomerName);
    Assert.Contains("402 Raw Tower", order.DeliveryAddress);
    Assert.Equal("Mumbai", order.City);
    Assert.Equal("400001", order.Pincode);
    Assert.Equal("Snapshot Runner", item.ProductName);
    Assert.Equal("P7-SNAP", item.Sku);
    Assert.Equal(5500m, item.UnitPrice);
    Assert.Equal(5500m, item.LineTotal);
    Assert.Null(item.ProductId);
    Assert.Equal(5750m, order.Total);
  }

  [Fact]
  public async Task OrdersEndpoints_RequireAuthentication()
  {
    using var anonymousClient = _fixture.Factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
    {
      BaseAddress = new Uri("https://localhost")
    });

    Assert.Equal(
      HttpStatusCode.Unauthorized,
      (await anonymousClient.GetAsync("/api/orders")).StatusCode);
    Assert.Equal(
      HttpStatusCode.Unauthorized,
      (await anonymousClient.GetAsync("/api/orders/ORD-ANY")).StatusCode);
    Assert.Equal(
      HttpStatusCode.Unauthorized,
      (await PostOrderAsync(anonymousClient, new { paymentMethod = "upi" })).StatusCode);
  }

  [Fact]
  public async Task ProductWriteEndpoints_RequireAdminRole()
  {
    using var anonymousClient = _fixture.Factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
    {
      BaseAddress = new Uri("https://localhost")
    });

    Assert.Equal(
      HttpStatusCode.Unauthorized,
      (await anonymousClient.PostAsJsonAsync("/api/products", new { name = "Blocked Product" })).StatusCode);

    var customer = await CreateUserAsync();
    using var customerClient = _fixture.CreateAuthenticatedClient(customer.Token);

    Assert.Equal(
      HttpStatusCode.Forbidden,
      (await customerClient.PostAsJsonAsync("/api/products", new { name = "Blocked Product" })).StatusCode);
    Assert.Equal(
      HttpStatusCode.Forbidden,
      (await customerClient.PutAsJsonAsync("/api/products/999999", new { name = "Blocked Update" })).StatusCode);
    Assert.Equal(
      HttpStatusCode.Forbidden,
      (await customerClient.DeleteAsync("/api/products/999999")).StatusCode);
  }

  [Fact]
  public async Task HealthEndpoints_AreAnonymousAndReportReady()
  {
    using var anonymousClient = _fixture.Factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
    {
      BaseAddress = new Uri("https://localhost")
    });

    var live = await anonymousClient.GetAsync("/health");
    var ready = await anonymousClient.GetAsync("/health/ready");

    Assert.Equal(HttpStatusCode.OK, live.StatusCode);
    Assert.Equal(HttpStatusCode.OK, ready.StatusCode);
  }

  private async Task<TestUser> CreateUserAsync()
  {
    using var scope = _fixture.Factory.Services.CreateScope();
    var userManager = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
    var jwtTokenService = scope.ServiceProvider.GetRequiredService<IJwtTokenService>();
    var email = $"phase7.{Guid.NewGuid():N}@example.com";
    var user = new ApplicationUser
    {
      Name = "Phase Seven Tester",
      Email = email,
      UserName = email,
      EmailConfirmed = true,
      IsBlocked = false,
      CreatedAt = DateTime.UtcNow
    };

    var createResult = await userManager.CreateAsync(user, "Test!Pass123");
    Assert.True(createResult.Succeeded, string.Join("; ", createResult.Errors.Select(error => error.Description)));
    var roleResult = await userManager.AddToRoleAsync(user, AppRoles.Customer);
    Assert.True(roleResult.Succeeded, string.Join("; ", roleResult.Errors.Select(error => error.Description)));

    var token = await jwtTokenService.CreateAccessTokenAsync(user);
    return new TestUser(user.Id, email, token.AccessToken);
  }

  private async Task<Product> CreateProductAsync(decimal price, string name, string sku)
  {
    using var scope = _fixture.Factory.Services.CreateScope();
    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
    var product = new Product
    {
      Name = name,
      Brand = "SoleRaw",
      Price = price,
      Image = "/asset/products/product1.png",
      Images = ["/asset/products/product1.png"],
      Description = "Phase 7 test product",
      Tag = "PHASE7",
      Sku = sku,
      Weight = "300G",
      Colorway = "BLACK",
      Spec = "TEST SNAPSHOT",
      Theme = "lime"
    };
    db.Products.Add(product);
    await db.SaveChangesAsync();
    return product;
  }

  private static async Task<CustomerAddressResponseDto> CreateAddressAsync(
    HttpClient client,
    string fullName)
  {
    var response = await client.PostAsJsonAsync("/api/addresses", new
    {
      fullName,
      phoneNumber = "9876543210",
      addressLine1 = "402 Raw Tower, Sector 4",
      addressLine2 = "Near Archive Warehouse",
      landmark = "Central Monolith",
      city = "Mumbai",
      state = "Maharashtra",
      postalCode = "400001",
      country = "India",
      addressType = "Home",
      isDefault = true
    });
    Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    return await ReadAsync<CustomerAddressResponseDto>(response);
  }

  private static async Task AddToCartAsync(HttpClient client, int productId, int quantity)
  {
    var response = await client.PostAsJsonAsync("/api/cart/items", new { productId, quantity });
    Assert.Equal(HttpStatusCode.OK, response.StatusCode);
  }

  private static HttpRequestMessage CreateOrderRequest(object body, string? idempotencyKey = null)
  {
    var request = new HttpRequestMessage(HttpMethod.Post, "/api/orders")
    {
      Content = JsonContent.Create(body)
    };
    if (!string.IsNullOrWhiteSpace(idempotencyKey))
    {
      request.Headers.TryAddWithoutValidation("Idempotency-Key", idempotencyKey);
    }

    return request;
  }

  private static Task<HttpResponseMessage> PostOrderAsync(
    HttpClient client,
    object body,
    string? idempotencyKey = null)
  {
    return client.SendAsync(CreateOrderRequest(body, idempotencyKey));
  }

  private static async Task<T> ReadAsync<T>(HttpResponseMessage response)
  {
    var value = await response.Content.ReadFromJsonAsync<T>(JsonOptions);
    Assert.NotNull(value);
    return value!;
  }

  private static async Task AssertProblemAsync(
    HttpResponseMessage response,
    HttpStatusCode expectedStatus,
    string expectedCode)
  {
    Assert.Equal(expectedStatus, response.StatusCode);
    var document = await response.Content.ReadFromJsonAsync<JsonElement>(JsonOptions);
    Assert.Equal(JsonValueKind.Object, document.ValueKind);
    Assert.True(document.TryGetProperty("code", out var code));
    Assert.Equal(expectedCode, code.GetString());
  }

  private sealed record TestUser(int Id, string Email, string Token);
}

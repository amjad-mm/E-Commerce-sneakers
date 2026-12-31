using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using SoleRaw.Api.Models;

namespace SoleRaw.Api.Data;

public class ApplicationDbContext : IdentityDbContext<ApplicationUser, IdentityRole<int>, int>
{
  public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
    : base(options)
  {
  }

  public DbSet<Product> Products { get; set; }
  public DbSet<Category> Categories { get; set; }
  public DbSet<Cart> Carts { get; set; }
  public DbSet<CartItem> CartItems { get; set; }
  public DbSet<Wishlist> Wishlists { get; set; }
  public DbSet<WishlistItem> WishlistItems { get; set; }
  public DbSet<CustomerAddress> CustomerAddresses { get; set; }
  public DbSet<Order> Orders { get; set; }
  public DbSet<OrderItem> OrderItems { get; set; }

  protected override void OnModelCreating(ModelBuilder modelBuilder)
  {
    base.OnModelCreating(modelBuilder);

    modelBuilder.Entity<ApplicationUser>(user =>
    {
      user.Property(u => u.Name)
        .IsRequired()
        .HasMaxLength(120);

      user.Property(u => u.IsBlocked)
        .HasDefaultValue(false);

      user.Property(u => u.CreatedAt)
        .IsRequired();
    });

    modelBuilder.Entity<Product>()
      .Property(p => p.Price)
      .HasPrecision(18, 2);

    modelBuilder.Entity<Cart>(cart =>
    {
      cart.Property(c => c.CreatedAt).IsRequired();
      cart.Property(c => c.UpdatedAt).IsRequired();
      cart.Property(c => c.RowVersion).IsRowVersion();

      cart.HasIndex(c => c.UserId).IsUnique();

      cart.HasOne(c => c.User)
        .WithOne(u => u.Cart)
        .HasForeignKey<Cart>(c => c.UserId)
        .OnDelete(DeleteBehavior.Cascade);
    });

    modelBuilder.Entity<CartItem>(item =>
    {
      item.Property(i => i.Quantity).IsRequired();

      item.ToTable("CartItems", table =>
      {
        table.HasCheckConstraint(
          "CK_CartItems_Quantity",
          "[Quantity] >= 1 AND [Quantity] <= 10");
      });

      item.HasIndex(i => new { i.CartId, i.ProductId }).IsUnique();

      item.HasOne(i => i.Cart)
        .WithMany(c => c.Items)
        .HasForeignKey(i => i.CartId)
        .OnDelete(DeleteBehavior.Cascade);

      item.HasOne(i => i.Product)
        .WithMany(p => p.CartItems)
        .HasForeignKey(i => i.ProductId)
        .OnDelete(DeleteBehavior.Cascade);
    });

    modelBuilder.Entity<Wishlist>(wishlist =>
    {
      wishlist.Property(w => w.CreatedAt).IsRequired();
      wishlist.Property(w => w.UpdatedAt).IsRequired();

      wishlist.HasIndex(w => w.UserId).IsUnique();

      wishlist.HasOne(w => w.User)
        .WithOne(u => u.Wishlist)
        .HasForeignKey<Wishlist>(w => w.UserId)
        .OnDelete(DeleteBehavior.Cascade);
    });

    modelBuilder.Entity<WishlistItem>(item =>
    {
      item.Property(i => i.CreatedAt).IsRequired();

      item.HasIndex(i => new { i.WishlistId, i.ProductId }).IsUnique();

      item.HasOne(i => i.Wishlist)
        .WithMany(w => w.Items)
        .HasForeignKey(i => i.WishlistId)
        .OnDelete(DeleteBehavior.Cascade);

      item.HasOne(i => i.Product)
        .WithMany(p => p.WishlistItems)
        .HasForeignKey(i => i.ProductId)
        .OnDelete(DeleteBehavior.Cascade);
    });

    modelBuilder.Entity<CustomerAddress>(address =>
    {
      address.Property(a => a.FullName)
        .IsRequired()
        .HasMaxLength(120);

      address.Property(a => a.PhoneNumber)
        .IsRequired()
        .HasMaxLength(20);

      address.Property(a => a.AddressLine1)
        .IsRequired()
        .HasMaxLength(200);

      address.Property(a => a.AddressLine2)
        .HasMaxLength(200);

      address.Property(a => a.Landmark)
        .HasMaxLength(200);

      address.Property(a => a.City)
        .IsRequired()
        .HasMaxLength(60);

      address.Property(a => a.State)
        .IsRequired()
        .HasMaxLength(60);

      address.Property(a => a.PostalCode)
        .IsRequired()
        .HasMaxLength(6);

      address.Property(a => a.Country)
        .IsRequired()
        .HasMaxLength(80);

      address.Property(a => a.AddressType)
        .HasConversion<string>()
        .HasMaxLength(20)
        .IsRequired();

      address.Property(a => a.IsDefault)
        .IsRequired()
        .HasDefaultValue(false);

      address.Property(a => a.CreatedAt)
        .IsRequired();

      address.Property(a => a.UpdatedAt)
        .IsRequired();

      address.HasIndex(a => a.UserId);

      address.HasIndex(a => new { a.UserId, a.IsDefault })
        .HasDatabaseName("IX_CustomerAddresses_UserId_IsDefault")
        .IsUnique()
        .HasFilter("[IsDefault] = 1");

      address.ToTable("CustomerAddresses", table =>
      {
        table.HasCheckConstraint(
          "CK_CustomerAddresses_PostalCode",
          "[PostalCode] NOT LIKE '%[^0-9]%' AND LEN([PostalCode]) = 6");

        table.HasCheckConstraint(
          "CK_CustomerAddresses_AddressType",
          "[AddressType] IN ('Home', 'Work', 'Other')");

        table.HasCheckConstraint(
          "CK_CustomerAddresses_PhoneLength",
          "LEN([PhoneNumber]) >= 7 AND LEN([PhoneNumber]) <= 20");
      });

      address.HasOne(a => a.User)
        .WithMany(user => user.Addresses)
        .HasForeignKey(a => a.UserId)
        .OnDelete(DeleteBehavior.Cascade);
    });

    modelBuilder.Entity<Order>(order =>
    {
      order.Property(o => o.OrderNumber)
        .IsRequired()
        .HasMaxLength(40);

      order.Property(o => o.Status)
        .IsRequired()
        .HasMaxLength(20);

      order.Property(o => o.PaymentMethod)
        .IsRequired()
        .HasMaxLength(30);

      order.Property(o => o.PaymentStatus)
        .IsRequired()
        .HasMaxLength(20);

      order.Property(o => o.Subtotal)
        .HasPrecision(18, 2);

      order.Property(o => o.ShippingCharge)
        .HasPrecision(18, 2);

      order.Property(o => o.TotalAmount)
        .HasPrecision(18, 2);

      order.Property(o => o.RecipientName)
        .IsRequired()
        .HasMaxLength(120);

      order.Property(o => o.PhoneNumber)
        .IsRequired()
        .HasMaxLength(20);

      order.Property(o => o.AddressLine1)
        .IsRequired()
        .HasMaxLength(200);

      order.Property(o => o.AddressLine2)
        .HasMaxLength(200);

      order.Property(o => o.Landmark)
        .HasMaxLength(200);

      order.Property(o => o.City)
        .IsRequired()
        .HasMaxLength(60);

      order.Property(o => o.State)
        .IsRequired()
        .HasMaxLength(60);

      order.Property(o => o.PostalCode)
        .IsRequired()
        .HasMaxLength(6);

      order.Property(o => o.Country)
        .IsRequired()
        .HasMaxLength(80);

      order.Property(o => o.IdempotencyKey)
        .HasMaxLength(100);

      order.Property(o => o.OrderDate)
        .IsRequired();

      order.HasIndex(o => o.OrderNumber)
        .IsUnique()
        .HasDatabaseName("IX_Orders_OrderNumber");

      order.HasIndex(o => new { o.UserId, o.OrderDate })
        .HasDatabaseName("IX_Orders_UserId_OrderDate");

      order.HasIndex(o => new { o.UserId, o.IdempotencyKey })
        .IsUnique()
        .HasFilter("[IdempotencyKey] IS NOT NULL")
        .HasDatabaseName("IX_Orders_UserId_IdempotencyKey");

      order.ToTable("Orders", table =>
      {
        table.HasCheckConstraint(
          "CK_Orders_Status",
          "[Status] IN ('placed', 'processing', 'shipped', 'delivered', 'cancelled')");

        table.HasCheckConstraint(
          "CK_Orders_PaymentMethod",
          "[PaymentMethod] IN ('upi', 'card', 'cash-on-delivery', 'online-payment')");

        table.HasCheckConstraint(
          "CK_Orders_PaymentStatus",
          "[PaymentStatus] IN ('pending', 'paid', 'failed', 'refunded')");

        table.HasCheckConstraint(
          "CK_Orders_Amounts",
          "[Subtotal] >= 0 AND [ShippingCharge] >= 0 AND [TotalAmount] >= 0 " +
          "AND [TotalAmount] = [Subtotal] + [ShippingCharge]");
      });

      order.HasOne(o => o.User)
        .WithMany(user => user.Orders)
        .HasForeignKey(o => o.UserId)
        .OnDelete(DeleteBehavior.Restrict);
    });

    modelBuilder.Entity<OrderItem>(item =>
    {
      item.Property(i => i.ProductName)
        .IsRequired()
        .HasMaxLength(200);

      item.Property(i => i.ProductBrand)
        .IsRequired()
        .HasMaxLength(120);

      item.Property(i => i.Sku)
        .IsRequired()
        .HasMaxLength(100);

      item.Property(i => i.Image)
        .IsRequired()
        .HasMaxLength(500);

      item.Property(i => i.UnitPrice)
        .HasPrecision(18, 2);

      item.Property(i => i.LineTotal)
        .HasPrecision(18, 2);

      item.HasIndex(i => i.OrderId)
        .HasDatabaseName("IX_OrderItems_OrderId");

      item.HasIndex(i => i.ProductId)
        .HasDatabaseName("IX_OrderItems_ProductId");

      item.HasIndex(i => new { i.OrderId, i.ProductId })
        .IsUnique()
        .HasFilter("[ProductId] IS NOT NULL")
        .HasDatabaseName("IX_OrderItems_OrderId_ProductId");

      item.ToTable("OrderItems", table =>
      {
        table.HasCheckConstraint(
          "CK_OrderItems_Quantity",
          "[Quantity] >= 1 AND [Quantity] <= 1000");

        table.HasCheckConstraint(
          "CK_OrderItems_Amounts",
          "[UnitPrice] >= 0 AND [LineTotal] >= 0 " +
          "AND [LineTotal] = [UnitPrice] * [Quantity]");
      });

      item.HasOne(i => i.Order)
        .WithMany(order => order.Items)
        .HasForeignKey(i => i.OrderId)
        .OnDelete(DeleteBehavior.Cascade);

      item.HasOne(i => i.Product)
        .WithMany()
        .HasForeignKey(i => i.ProductId)
        .OnDelete(DeleteBehavior.SetNull);
    });
  }
}

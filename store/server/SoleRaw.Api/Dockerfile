# syntax=docker/dockerfile:1

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY SoleRaw.Api/SoleRaw.Api.csproj SoleRaw.Api/
RUN dotnet restore SoleRaw.Api/SoleRaw.Api.csproj

COPY SoleRaw.Api/ SoleRaw.Api/
WORKDIR /src/SoleRaw.Api
RUN dotnet publish SoleRaw.Api.csproj -c Release -o /app/publish --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
COPY --from=build /app/publish .
USER $APP_UID
ENTRYPOINT ["dotnet", "SoleRaw.Api.dll"]

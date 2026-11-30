# Ongaku Premium: one-time Stripe setup.
# Creates the product, the $3/month and $25/year prices and the webhook (the «bot» that turns Premium on after payment),
# then stores everything as Cloudflare Worker secrets. Your Stripe key is typed by you and never written to disk.
# Run from the Ongaku folder:  powershell -ExecutionPolicy Bypass -File .\setup-premium.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$site = 'https://ongaku.vibe-code-project.online'

Write-Host ''
Write-Host 'Ongaku Premium - setup Stripe' -ForegroundColor Magenta
Write-Host 'Stripe Dashboard -> Developers -> API keys -> Secret key (sk_live_... or sk_test_... for testing).'
$secure = Read-Host 'Paste the Stripe secret key' -AsSecureString
$key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($key -notmatch '^(sk|rk)_(live|test)_') { throw 'This does not look like a Stripe secret key.' }
$headers = @{ Authorization = "Bearer $key"; 'Stripe-Version' = '2026-04-22.dahlia' }

function Stripe($method, $path, $body) {
  $request = @{ Method = $method; Uri = "https://api.stripe.com/v1$path"; Headers = $headers }
  if ($body) { $request.Body = $body; $request.ContentType = 'application/x-www-form-urlencoded' }
  Invoke-RestMethod @request
}

# Prices are found again by lookup key, so running this twice does not create duplicates.
$existing = (Stripe GET '/prices?lookup_keys[]=ongaku_premium_month&lookup_keys[]=ongaku_premium_year&active=true').data
$month = $existing | Where-Object lookup_key -eq 'ongaku_premium_month' | Select-Object -First 1
$year = $existing | Where-Object lookup_key -eq 'ongaku_premium_year' | Select-Object -First 1
if (-not $month -or -not $year) {
  $product = if ($month) { $month.product } elseif ($year) { $year.product } else {
    (Stripe POST '/products' @{ name = 'Ongaku Premium'; description = 'Profile colours, effects, avatar ring, Premium badge and exclusive player themes.'; tax_code = 'txcd_10103000' }).id
  }
  if (-not $month) {
    $month = Stripe POST '/prices' @{ product = $product; currency = 'usd'; unit_amount = 300; 'recurring[interval]' = 'month'; lookup_key = 'ongaku_premium_month'; nickname = 'Month'; tax_behavior = 'inclusive' }
  }
  if (-not $year) {
    $year = Stripe POST '/prices' @{ product = $product; currency = 'usd'; unit_amount = 2500; 'recurring[interval]' = 'year'; lookup_key = 'ongaku_premium_year'; nickname = 'Year'; tax_behavior = 'inclusive' }
  }
}
Write-Host "Prices: month $($month.id), year $($year.id)" -ForegroundColor Green

# Webhook: Stripe only shows the signing secret when the endpoint is created, so an old one for the same address is replaced.
$hookUrl = "$site/api/premium/webhook"
foreach ($old in (Stripe GET '/webhook_endpoints?limit=100').data | Where-Object url -eq $hookUrl) { Stripe DELETE "/webhook_endpoints/$($old.id)" | Out-Null }
$events = 'checkout.session.completed','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted','invoice.paid'
$hookBody = @{ url = $hookUrl; description = 'Ongaku Premium bot' }
for ($i = 0; $i -lt $events.Count; $i++) { $hookBody["enabled_events[$i]"] = $events[$i] }
$hook = Stripe POST '/webhook_endpoints' $hookBody
Write-Host "Webhook: $hookUrl" -ForegroundColor Green

# Customer portal (cancel / change card) must be switched on once.
try {
  $configs = (Stripe GET '/billing_portal/configurations?is_default=true').data
  if (-not $configs) {
    Stripe POST '/billing_portal/configurations' @{ 'features[subscription_cancel][enabled]' = 'true'; 'features[payment_method_update][enabled]' = 'true'; 'features[invoice_history][enabled]' = 'true'; 'default_return_url' = $site } | Out-Null
  }
} catch { Write-Host 'Turn on the customer portal in Stripe: Settings -> Billing -> Customer portal.' -ForegroundColor Yellow }

$managed = Read-Host 'Is Managed Payments switched on in your Stripe account (Stripe handles VAT/taxes as the seller)? y/n'

function Put-Secret($name, $value) {
  $value | & npx --yes wrangler@4 secret put $name
  if ($LASTEXITCODE -ne 0) { throw "Could not save $name in Cloudflare." }
}
Put-Secret 'STRIPE_SECRET_KEY' $key
Put-Secret 'STRIPE_WEBHOOK_SECRET' $hook.secret
Put-Secret 'STRIPE_PRICE_MONTH' $month.id
Put-Secret 'STRIPE_PRICE_YEAR' $year.id
Put-Secret 'STRIPE_MANAGED_PAYMENTS' ($(if ($managed -match '^[yYдД]') { '1' } else { '0' }))
$key = $null

Write-Host ''
Write-Host 'Done! Premium payments are on. Open the player -> profile -> Ongaku Premium.' -ForegroundColor Magenta

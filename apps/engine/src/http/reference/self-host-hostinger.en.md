---
slug: self-host-hostinger
summary: Set up SubKit with Docker Manager and HTTPS on a Hostinger VPS.
section: start
order: 6
audience: operator
---
## Run SubKit on Hostinger

Use a KVM 2 or larger VPS with Docker Manager and ports 80 and 443 available. The SubKit project starts its own HTTPS proxy and keeps certificates in the `subkit_certificates` volume.

1. Open **Docker Manager → Projects → Compose → Compose from URL**. Enter the URL of the `hostinger-compose.yml` asset from your SubKit release and name the project `subkit`. [SubKit releases](https://github.com/MikeBild/subkit/releases)
2. Set the project variable `SUBKIT_PUBLIC_IP` to the public IPv4 address of your VPS. Your HTTPS hostname is the IPv4 address followed by `.sslip.io`. To use your own domain, set `SUBKIT_DOMAIN` to its full hostname instead and point its DNS record at your VPS.
3. Deploy the project. Open the logs for the `engine` service and follow the HTTPS link printed after `Open`.
4. Create the workspace and admin account in the Cockpit. Save the vault master key somewhere secure and start with the workspace example.

The database and object store are available only on the internal Docker network. Back up the volumes as described in “Run the engine”.

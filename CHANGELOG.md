# Changelog

All notable changes to OpenPacketLab are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- Discrete-event network simulator with Ethernet, ARP, IPv4, ICMP, UDP and TCP.
- Switching: MAC learning, VLANs, 802.1Q trunks, spanning tree, port security, SVIs and Layer 3 switching.
- Routing: static, RIPv2, OSPF and EIGRP; subinterfaces, loopbacks and serial links; NAT and ACLs.
- Services: DHCP (server, client, relay), DNS, HTTP and syslog.
- IOS-style command line with help, completion, configuration files, Telnet and SSH.
- PC command prompt, IP configuration, web browser and terminal apps.
- Apple-style interface with light and dark mode, simulation mode, command palette, backups and sample labs.
- Desktop app for macOS, Windows and Linux (Tauri 2) with `.opl` file association.
- Docker image and Portainer stack.
- Release workflow, package manifests and the `opl` dev tool.
- Backup destinations with independent schedules: folders and drives, SMB/NFS shares, S3 and compatible storage, Google Drive, OneDrive, Dropbox, WebDAV, SFTP, FTP/FTPS, HTTP endpoints and rclone. Retention per lab, skip when unchanged, catch-up of missed runs and a run history.
- New app icon.
- Import Cisco Packet Tracer `.pkt` and `.pka` files (devices, layout, cabling, IOS configs and host IP settings) with an import report.
- Export a lab or all labs (`.oplbundle`) and import them back; drag and drop files onto the canvas.

### Changed
- DHCP clients keep retrying in the background after falling back to an APIPA address.

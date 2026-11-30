import type { Module } from "../types";

export const wireless: Module = {
  id: "wireless",
  title: "Wireless",
  blurb: "802.11 standards, bands and channels, AP architectures and securing Wi-Fi.",
  icon: "wifi",
  lessons: [
    {
      id: "wireless-fundamentals",
      title: "Wi-Fi standards, bands and channels",
      summary: "802.11 generations, 2.4, 5 and 6 GHz, non-overlapping channels, antennas and site surveys.",
      tracks: ["Network+", "CCNA"],
      objectives: ["N10-009 2.3", "200-301 1.11", "200-301 2.6"],
      minutes: 14,
      blocks: [
        { t: "p", text: "Wi-Fi is IEEE **802.11**. The medium is shared radio, so it is half duplex and uses **CSMA/CA** (collision avoidance): stations listen, wait a random backoff, and every unicast frame is acknowledged." },
        {
          t: "table",
          head: ["Standard", "Wi-Fi name", "Bands", "Max data rate", "Key features"],
          rows: [
            ["802.11a", "", "5 GHz", "54 Mbps", "OFDM"],
            ["802.11b", "", "2.4 GHz", "11 Mbps", "DSSS"],
            ["802.11g", "", "2.4 GHz", "54 Mbps", "OFDM, backward compatible with b"],
            ["802.11n", "Wi-Fi 4", "2.4 / 5 GHz", "600 Mbps", "MIMO, 40 MHz channels"],
            ["802.11ac", "Wi-Fi 5", "5 GHz", "About 6.9 Gbps", "MU-MIMO (downlink), 80/160 MHz"],
            ["802.11ax", "Wi-Fi 6 / 6E", "2.4 / 5 (/ 6 GHz for 6E)", "About 9.6 Gbps", "OFDMA, uplink MU-MIMO, BSS coloring, target wake time"],
            ["802.11be", "Wi-Fi 7", "2.4 / 5 / 6 GHz", "About 46 Gbps", "320 MHz channels, multi-link operation, 4096-QAM"],
          ],
        },
        {
          t: "diagram",
          caption: "2.4 GHz channels are 5 MHz apart but about 22 MHz wide, so only 1, 6 and 11 don't overlap (in North America).",
          d: {
            kind: "spectrum",
            title: "2.4 GHz band",
            min: 2400,
            max: 2485,
            unit: "MHz",
            ticks: [2412, 2437, 2462],
            bands: [
              { from: 2401, to: 2423, label: "Ch 1", tone: "blue" },
              { from: 2426, to: 2448, label: "Ch 6", tone: "green" },
              { from: 2451, to: 2473, label: "Ch 11", tone: "orange" },
              { from: 2406, to: 2428, label: "Ch 2 overlaps 1 and 6", tone: "gray", row: 1 },
              { from: 2421, to: 2443, label: "Ch 5", tone: "gray", row: 2 },
            ],
          },
        },
        {
          t: "diagram",
          d: {
            kind: "compare",
            items: [
              { title: "2.4 GHz", tone: "orange", points: ["Longer range, better through walls", "Only 3 non-overlapping channels", "Crowded: microwaves, Bluetooth, neighbors"] },
              { title: "5 GHz", tone: "blue", points: ["Shorter range, more throughput", "About 25 non-overlapping 20 MHz channels", "Some channels need DFS to avoid radar"] },
              { title: "6 GHz (Wi-Fi 6E/7)", tone: "purple", points: ["Clean spectrum, up to 59 20 MHz channels", "Requires WPA3", "Shortest range of the three"] },
            ],
          },
        },
        { t: "h", text: "Terminology" },
        {
          t: "table",
          head: ["Term", "Meaning"],
          rows: [
            ["SSID", "The network name. Can be hidden, but hiding is not security."],
            ["BSS / BSSID", "One AP and its clients / the AP radio's MAC address"],
            ["ESS", "Several APs sharing one SSID so clients can roam"],
            ["IBSS / ad hoc", "Devices talking directly with no AP"],
            ["Channel bonding", "Combining 20 MHz channels into 40, 80, 160 or 320 MHz for more throughput"],
            ["MIMO / MU-MIMO", "Multiple antennas for multiple spatial streams / to several clients at once"],
            ["RSSI / SNR", "Received signal strength (dBm, closer to 0 is stronger) / signal-to-noise ratio (aim for 25 dB+)"],
            ["Band steering", "Pushing dual-band clients onto 5 or 6 GHz"],
          ],
        },
        { t: "h", text: "Antennas and surveys" },
        { t: "p", text: "**Omnidirectional** antennas radiate in all horizontal directions, ideal for ceiling-mounted APs. **Directional** antennas (Yagi, patch, parabolic) focus energy for point-to-point links or long corridors. A **site survey** (passive, active or predictive) measures coverage and interference to place APs and plan channels. A **heat map** visualizes the result. Aim for 15 to 20% cell overlap so clients can roam." },
        { t: "h", text: "AP architectures" },
        {
          t: "table",
          head: ["Model", "How it works"],
          rows: [
            ["Autonomous", "Each AP configured on its own. Fine for a home or tiny office."],
            ["Lightweight + WLC", "APs tunnel control (and usually data) to a wireless LAN controller using CAPWAP (UDP 5246 control, 5247 data). Central config, RF management and roaming."],
            ["Cloud-managed", "APs managed from a cloud dashboard (for example Meraki)."],
            ["FlexConnect", "Lightweight APs at branches switch data locally but are managed by a central WLC."],
            ["Mesh", "APs connect to each other wirelessly where cabling isn't possible."],
          ],
        },
        { t: "callout", kind: "cisco", text: "CCNA expects you to know WLC port types (service port, distribution system port, console, redundancy), AP modes (local, FlexConnect, monitor, sniffer, bridge/mesh) and that an AP's switch port is an access port in local mode but a trunk in FlexConnect mode." },
      ],
      terms: [
        { term: "CSMA/CA", def: "Carrier Sense Multiple Access with Collision Avoidance, used by Wi-Fi." },
        { term: "CAPWAP", def: "Control and Provisioning of Wireless Access Points: the tunnel between lightweight APs and a WLC." },
        { term: "DFS", def: "Dynamic Frequency Selection: 5 GHz APs must vacate channels where radar is detected." },
      ],
      quiz: [
        { q: "Which 2.4 GHz channels don't overlap in North America?", choices: ["1, 5, 9", "1, 6, 11", "2, 7, 12", "1, 7, 13"], answer: 1, why: "1, 6 and 11." },
        { q: "Which standard is Wi-Fi 6?", choices: ["802.11n", "802.11ac", "802.11ax", "802.11be"], answer: 2, why: "802.11ax is Wi-Fi 6 (and 6E in the 6 GHz band)." },
        { q: "Lightweight APs talk to a WLC using…", choices: ["LWAPP over TCP", "CAPWAP over UDP", "SNMP", "802.1X"], answer: 1, why: "CAPWAP uses UDP 5246 and 5247." },
        { q: "Which signal is strongest?", choices: ["-85 dBm", "-70 dBm", "-55 dBm", "-90 dBm"], answer: 2, why: "dBm values closer to zero are stronger." },
      ],
      related: ["wireless-security", "qos"],
    },
    {
      id: "wireless-security",
      title: "Securing wireless networks",
      summary: "WEP to WPA3, personal versus enterprise, EAP methods and common wireless attacks.",
      tracks: ["Network+", "CCNA"],
      objectives: ["N10-009 4.3", "200-301 5.9", "200-301 5.10"],
      minutes: 10,
      blocks: [
        {
          t: "table",
          head: ["Protocol", "Encryption", "Status"],
          rows: [
            ["WEP", "RC4 with 24-bit IV", "Broken in minutes. Never use."],
            ["WPA", "TKIP (RC4)", "Deprecated"],
            ["WPA2", "AES-CCMP", "Still common. Personal mode vulnerable to offline dictionary attacks on weak passphrases and to KRACK if unpatched."],
            ["WPA3", "AES-CCMP / GCMP-256, SAE", "Current. SAE resists offline guessing; forward secrecy; protected management frames required."],
          ],
        },
        {
          t: "diagram",
          d: {
            kind: "compare",
            items: [
              { title: "Personal (PSK / SAE)", tone: "orange", points: ["One shared passphrase for everyone", "Simple: homes and small offices", "Changing it means updating every device", "WPA3-Personal uses SAE instead of PSK"] },
              { title: "Enterprise (802.1X)", tone: "blue", points: ["Each user or device authenticates individually", "RADIUS server checks credentials or certificates", "Revoke one user without touching others", "Per-user VLANs and policies"] },
            ],
          },
        },
        { t: "h", text: "EAP methods" },
        {
          t: "table",
          head: ["Method", "Credentials", "Notes"],
          rows: [
            ["EAP-TLS", "Client and server certificates", "Most secure; needs a PKI"],
            ["PEAP", "Server certificate + username/password (MSCHAPv2) in a TLS tunnel", "Very common with Active Directory"],
            ["EAP-TTLS", "Server certificate + inner method", "Similar to PEAP"],
            ["EAP-FAST", "Protected Access Credential (PAC)", "Cisco; no certificates required"],
          ],
        },
        { t: "h", text: "Wireless threats" },
        { t: "list", items: [
          "**Rogue AP**: an unauthorized AP plugged into the wired network, bypassing security. Detect with WIPS and NAC.",
          "**Evil twin**: an attacker's AP broadcasting your SSID to capture logins.",
          "**Deauthentication attack**: forged deauth frames kick clients off, often to capture a handshake. WPA3 and 802.11w protected management frames stop it.",
          "**War driving**: scanning for networks from a vehicle.",
          "**Jamming**: RF interference that denies service.",
          "**WPS PIN brute force**: disable WPS.",
        ] },
        { t: "p", text: "Guest networks should be isolated from the corporate LAN, often with a **captive portal** that requires acceptance of terms before access, and **client isolation** so guests can't reach each other." },
      ],
      quiz: [
        { q: "Which protocol replaces the PSK handshake with SAE?", choices: ["WEP", "WPA", "WPA2", "WPA3"], answer: 3, why: "WPA3-Personal uses Simultaneous Authentication of Equals." },
        { q: "Which EAP method requires certificates on both client and server?", choices: ["PEAP", "EAP-TLS", "EAP-FAST", "LEAP"], answer: 1, why: "EAP-TLS uses mutual certificate authentication." },
        { q: "An attacker sets up an AP with your company's SSID in the lobby. This is…", choices: ["A rogue AP", "An evil twin", "War driving", "Bluejacking"], answer: 1, why: "An evil twin impersonates a legitimate SSID." },
      ],
      related: ["aaa", "security-concepts", "wireless-fundamentals"],
    },
  ],
};

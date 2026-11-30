// Concept labs: working networks that show one Network+ / CCNA idea each.

import { lab, type Sample } from "./builder";
import type { Host } from "../../engine/devices/host";

const WEB = (title: string, body: string) => `<html><head><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`;

export const CONCEPT_LABS: Sample[] = [
  // ------------------------------------------------------------ Fundamentals
  lab({
    id: "osi-encapsulation",
    title: "Follow a packet through the OSI layers",
    summary: "Open a web page across a router and watch each layer's header change hop by hop.",
    level: "Beginner",
    category: "Fundamentals",
    objectives: ["1.1", "1.4"],
    lesson: "osi-model",
    guide: {
      goal: "See encapsulation for real: which headers stay the same end to end and which ones are rewritten at every hop.",
      explain:
        "Data from an application (layer 7) is wrapped in a TCP segment (layer 4), then an IP packet (layer 3), then an Ethernet frame (layer 2), then sent as bits (layer 1). A switch only reads the frame. A router removes the frame, reads the packet, and builds a brand new frame for the next link. That is why MAC addresses change at every router while IP addresses stay the same.",
      tasks: [
        "Switch to Simulation mode (bottom panel) and set the filter to show HTTP, TCP, ARP and ICMP.",
        "Open PC1 → Desktop → Web Browser and go to 10.2.2.80.",
        "Step through the events. Click a PDU at each hop and compare the Ethernet and IP sections.",
        "Note the source and destination MAC on the PC1→R1 link and on the R1→Server link.",
        "Find the TTL in the IP header before and after R1.",
      ],
      hints: ["The first frames are ARP: PC1 needs R1's MAC before it can send anything off its own subnet.", "TCP's three-way handshake (SYN, SYN-ACK, ACK) happens before the HTTP GET."],
      solution: [
        "Source and destination IP (10.1.1.10 → 10.2.2.80) stay the same on both links.",
        "On the first link the frame goes from PC1's MAC to R1 Gi0/0's MAC; on the second link from R1 Gi0/1's MAC to the server's MAC.",
        "R1 decrements the TTL by one (128 → 127).",
        "SW1 and SW2 never change anything: they forward frames by MAC address only (layer 2).",
      ],
    },
    make: (b) => {
      const r = b.router("R1", 420, 120);
      const s1 = b.sw("SW1", 220, 250);
      const s2 = b.sw("SW2", 620, 250);
      const pc = b.pc("PC1", 120, 400, "10.1.1.10", "10.1.1.1");
      const srv = b.server("Server", 720, 400, "10.2.2.80", "10.2.2.1");
      srv.services!.http.files["index.html"] = WEB("Layers", "<p>This page crossed 7 layers down, 2 links, a router and 7 layers back up.</p>");
      b.link(pc, "Fa0", s1, "Fa0/1");
      b.link(s1, "Gi0/1", r, "Gi0/0");
      b.link(r, "Gi0/1", s2, "Gi0/1");
      b.link(srv, "Fa0", s2, "Fa0/1");
      b.ios(r, `interface Gi0/0
        ip address 10.1.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.2.2.1 255.255.255.0
        no shutdown`);
      b.note(140, 20, "L7 HTTP → L4 TCP → L3 IP → L2 Ethernet → L1 bits. Use Simulation mode and click each PDU to open its layers.");
    },
  }),
  lab({
    id: "hub-vs-switch",
    title: "Collision and broadcast domains",
    summary: "A hub and a switch side by side. See who receives each frame, and where collisions happen.",
    level: "Beginner",
    category: "Fundamentals",
    objectives: ["1.2", "2.2"],
    lesson: "switching-basics",
    guide: {
      goal: "Compare a hub (one shared collision domain) with a switch (one collision domain per port), and see that a router separates broadcast domains.",
      explain:
        "A hub is a layer 1 repeater: every bit that enters one port leaves every other port, so all its devices share one half-duplex collision domain and must take turns (CSMA/CD). A switch learns MAC addresses and forwards a unicast frame only out the port where the destination lives; every port is its own collision domain and runs full duplex. Broadcasts still reach every port of a switch. Only a router (or VLANs) splits broadcast domains.",
      tasks: [
        "In Simulation mode, ping from H1 to H2. Watch H3 receive (and discard) the same frame from the hub.",
        "Now ping from S1 to S2. S3 only sees the first ARP broadcast, not the ICMP packets.",
        "Ping from H1 to S1. Does the ARP broadcast from H1 reach the switch side?",
        "Run 'ping -t -l 1400 192.168.1.12' on H1 and H3 at the same time, then 'netstat -e' to look for collisions. Check 'show interfaces' on R1 Gi0/0 too.",
        "Count the collision domains and broadcast domains in this topology.",
      ],
      hints: ["Collision domains: every hub counts as one, every switch port counts as one, and every router port counts as one.", "R1 Gi0/0 negotiates 10 Mb/s half duplex with the hub. Look at 'show interfaces gi0/0'."],
      solution: [
        "Broadcast domains: 2 (one per router interface).",
        "Collision domains: 1 for the hub side (the hub and everything on it, including R1 Gi0/0) + 4 on the switch side (Fa0/1, Fa0/2, Fa0/3 and Gi0/1) = 5.",
        "H1's ARP broadcast stops at R1: routers do not forward broadcasts.",
      ],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const hub = b.hub("Hub", 220, 230);
      const sw = b.sw("SW1", 620, 230);
      const hs = [0, 1, 2].map((i) => b.pc(`H${i + 1}`, 100 + i * 120, 400, `192.168.1.${11 + i}`, "192.168.1.1"));
      const ss = [0, 1, 2].map((i) => b.pc(`S${i + 1}`, 500 + i * 120, 400, `192.168.2.${11 + i}`, "192.168.2.1"));
      hs.forEach((h, i) => b.link(h, "Fa0", hub, `Port${i + 1}`));
      ss.forEach((h, i) => b.link(h, "Fa0", sw, `Fa0/${i + 1}`));
      b.link(r, "Gi0/0", hub, "Port0");
      b.link(r, "Gi0/1", sw, "Gi0/1");
      b.ios(r, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 192.168.2.1 255.255.255.0
        no shutdown`);
      b.note(60, 20, "Left: hub = one shared collision domain (half duplex, 10 Mb/s). Right: switch = a collision domain per port. The router splits the broadcast domains.");
    },
  }),
  lab({
    id: "arp-mac-table",
    title: "ARP and the MAC address table",
    summary: "Watch a switch learn MAC addresses and PCs build their ARP caches.",
    level: "Beginner",
    category: "Fundamentals",
    objectives: ["1.1", "2.2", "5.5"],
    lesson: "arp",
    guide: {
      goal: "Understand how hosts find each other's MAC addresses (ARP) and how a switch learns which port each MAC lives on.",
      explain:
        "Before sending to an IP on its own subnet, a host broadcasts an ARP request: \"Who has 10.0.0.12? Tell 10.0.0.11\". The owner replies with its MAC, and both sides cache the answer. For destinations on other subnets the host ARPs for its default gateway instead. A switch learns the source MAC of every frame it receives and records it against that port and VLAN. Frames to unknown MACs are flooded out every port.",
      tasks: [
        "On SW1 run 'show mac address-table'. Only a few entries are present.",
        "On PC1 run 'arp -a', then 'ping 10.0.0.12', then 'arp -a' again.",
        "Check 'show mac address-table' on SW1 again. Which ports now have entries?",
        "Ping 8.8.8.8 from PC1 (it will fail: there is no Internet). Which MAC did PC1 learn, and why?",
        "Clear everything with 'arp -d' on PC1 and 'clear mac address-table dynamic' on SW1, then watch it rebuild in Simulation mode.",
      ],
      solution: [
        "After the ping, PC1's cache has 10.0.0.12 → PC2's MAC, and SW1 has PC1 on Fa0/1 and PC2 on Fa0/2.",
        "For 8.8.8.8, PC1 ARPs for its gateway 10.0.0.1, so R1's MAC appears in its cache.",
        "On R1, 'show arp' shows the router's own cache.",
      ],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 220);
      const hosts = [0, 1, 2].map((i) => b.pc(`PC${i + 1}`, 220 + i * 200, 380, `10.0.0.${11 + i}`, "10.0.0.1"));
      hosts.forEach((h, i) => b.link(h, "Fa0", sw, `Fa0/${i + 1}`));
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.ios(r, `interface Gi0/0
        ip address 10.0.0.1 255.255.255.0
        no shutdown`);
      b.note(600, 40, "Commands: arp -a, arp -d (PCs); show mac address-table, clear mac address-table dynamic (SW1); show arp (R1).");
    },
  }),
  lab({
    id: "traffic-types",
    title: "Unicast, broadcast and multicast",
    summary: "OSPF multicast, DHCP and ARP broadcasts and ping unicasts on one network.",
    level: "Intermediate",
    category: "Fundamentals",
    objectives: ["1.4"],
    lesson: "network-architecture",
    guide: {
      goal: "Recognize the three IPv4 traffic types by their destination addresses.",
      explain:
        "Unicast goes to one host (a normal IP and MAC). Broadcast goes to everyone in the subnet: 255.255.255.255 or the subnet broadcast, MAC ff:ff:ff:ff:ff:ff. Multicast goes to a group that hosts or routers join: 224.0.0.0/4, MAC starting 01:00:5e. OSPF uses 224.0.0.5, RIPv2 uses 224.0.0.9 and EIGRP uses 224.0.0.10. Anycast (one address, nearest of several hosts answers) is common in IPv6 and DNS but is not shown here.",
      tasks: [
        "Switch to Simulation mode and filter on OSPF only. Note the destination IP and MAC of the hello packets.",
        "Filter on DHCP. On PC1 run 'ipconfig /release' then 'ipconfig /renew'. What is the destination of the DISCOVER?",
        "Filter on ICMP and ARP and ping PC2 from PC1. Which frame is a broadcast and which are unicast?",
      ],
      solution: ["OSPF hellos: 224.0.0.5, MAC 01:00:5e:00:00:05 (multicast).", "DHCP DISCOVER: 0.0.0.0 → 255.255.255.255, MAC ff:ff:ff:ff:ff:ff (broadcast).", "ARP request: broadcast. ARP reply and ICMP echo: unicast."],
    },
    make: (b) => {
      const r1 = b.router("R1", 300, 100);
      const r2 = b.router("R2", 560, 100);
      const sw = b.sw("SW1", 300, 250);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(r1, "Gi0/0", sw, "Gi0/1");
      const p1 = b.pc("PC1", 180, 400);
      const p2 = b.pc("PC2", 420, 400);
      b.link(p1, "Fa0", sw, "Fa0/1");
      b.link(p2, "Fa0", sw, "Fa0/2");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.1 255.255.255.252
        no shutdown
        ip dhcp excluded-address 192.168.1.1 192.168.1.9
        ip dhcp pool LAN
        network 192.168.1.0 255.255.255.0
        default-router 192.168.1.1
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 0
        network 192.168.1.0 0.0.0.255 area 0`);
      b.ios(r2, `interface Gi0/1
        ip address 10.0.12.2 255.255.255.252
        no shutdown
        interface Loopback0
        ip address 2.2.2.2 255.255.255.255
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 0
        network 2.2.2.2 0.0.0.0 area 0`);
      b.note(560, 240, "Unicast: one to one. Broadcast: one to all (ff:ff:ff:ff:ff:ff). Multicast: one to a group (224.0.0.0/4, 01:00:5e:…).");
    },
  }),
  lab({
    id: "subnetting-vlsm",
    title: "Subnetting with VLSM",
    summary: "One /24 carved into /26, /27, /28 and /30 subnets sized to each department.",
    level: "Intermediate",
    category: "Fundamentals",
    objectives: ["1.7"],
    lesson: "vlsm-summarization",
    guide: {
      goal: "Practise variable-length subnet masks: give every network only the addresses it needs.",
      explain:
        "192.168.10.0/24 has 256 addresses. Sales needs 50 hosts → /26 (64 addresses, 62 usable). Engineering needs 25 → /27 (32, 30 usable). Management needs 10 → /28 (16, 14 usable). A point-to-point router link needs 2 → /30 (4, 2 usable). Allocate the biggest subnets first so every block starts on its own boundary.",
      tasks: [
        "Open each PC's IP Configuration and write down its network, broadcast address and usable range.",
        "On R1 run 'show ip interface brief' and 'show ip route'. Find each subnet and its prefix length.",
        "Ping from Sales1 to Mgmt1 (it crosses the /30 link).",
        "Challenge: what subnet would you give a new team of 12 hosts with the space that is left?",
      ],
      solution: [
        "Sales 192.168.10.0/26: hosts .1–.62, broadcast .63.",
        "Engineering 192.168.10.64/27: hosts .65–.94, broadcast .95.",
        "Management 192.168.10.96/28: hosts .97–.110, broadcast .111.",
        "R1–R2 link 192.168.10.112/30: hosts .113–.114, broadcast .115.",
        "12 hosts needs a /28: the next free /28 is 192.168.10.128/28 (.116–.127 is too small for a /28 boundary, so use .128).",
      ],
    },
    make: (b) => {
      const r1 = b.router("R1", 340, 120);
      const r2 = b.router("R2", 640, 120);
      const sa = b.sw("Sales-SW", 160, 260);
      const en = b.sw("Eng-SW", 420, 280);
      const mg = b.sw("Mgmt-SW", 700, 260);
      b.link(r1, "Gi0/0", sa, "Gi0/1");
      b.link(r1, "Gi0/1", en, "Gi0/1");
      b.link(r1, "Gi0/2", r2, "Gi0/2");
      b.link(r2, "Gi0/0", mg, "Gi0/1");
      const mk = (n: string, x: number, ip: string, gw: string, mask: string, sw: typeof sa, p: string) => b.link(b.pc(n, x, 420, ip, gw, "pc", mask), "Fa0", sw, p);
      mk("Sales1", 80, "192.168.10.10", "192.168.10.1", "255.255.255.192", sa, "Fa0/1");
      mk("Sales2", 220, "192.168.10.50", "192.168.10.1", "255.255.255.192", sa, "Fa0/2");
      mk("Eng1", 360, "192.168.10.70", "192.168.10.65", "255.255.255.224", en, "Fa0/1");
      mk("Eng2", 480, "192.168.10.90", "192.168.10.65", "255.255.255.224", en, "Fa0/2");
      mk("Mgmt1", 700, "192.168.10.100", "192.168.10.97", "255.255.255.240", mg, "Fa0/1");
      b.ios(r1, `interface Gi0/0
        description Sales /26
        ip address 192.168.10.1 255.255.255.192
        no shutdown
        interface Gi0/1
        description Engineering /27
        ip address 192.168.10.65 255.255.255.224
        no shutdown
        interface Gi0/2
        description Link to R2 /30
        ip address 192.168.10.113 255.255.255.252
        no shutdown
        ip route 192.168.10.96 255.255.255.240 192.168.10.114`);
      b.ios(r2, `interface Gi0/0
        description Management /28
        ip address 192.168.10.97 255.255.255.240
        no shutdown
        interface Gi0/2
        ip address 192.168.10.114 255.255.255.252
        no shutdown
        ip route 192.168.10.0 255.255.255.192 192.168.10.113
        ip route 192.168.10.64 255.255.255.224 192.168.10.113`);
      b.note(80, 20, "192.168.10.0/24 → Sales /26 (.0), Engineering /27 (.64), Management /28 (.96), R1–R2 /30 (.112). Biggest first!");
    },
  }),
  lab({
    id: "apipa",
    title: "APIPA: when DHCP can't be reached",
    summary: "One PC can reach the DHCP server, the other can't and falls back to 169.254.x.x.",
    level: "Beginner",
    category: "Fundamentals",
    objectives: ["1.7", "3.5", "5.3"],
    lesson: "dhcp",
    guide: {
      goal: "Recognize an APIPA (link-local) address and what it tells you about DHCP.",
      explain:
        "When a DHCP client gets no answer, Windows and most operating systems assign themselves an Automatic Private IP Address from 169.254.0.0/16 (RFC 3927). Hosts with APIPA can only talk to other APIPA hosts on the same link; they have no gateway. Seeing 169.254.x.x almost always means: no DHCP server reachable, a broken DHCP relay, or an exhausted pool.",
      tasks: [
        "Run 'ipconfig /all' on PC1 and on PC2. Compare the addresses.",
        "Why can't PC2 reach the DHCP server? Look at the topology.",
        "Connect SW2 to SW1 (use any free FastEthernet ports), wait for the link to turn green, then run 'ipconfig /renew' on PC2.",
      ],
      solution: ["PC1 got 192.168.50.100 from Server1. PC2 has 169.254.x.x/16 and no gateway because SW2 is not connected to SW1.", "After connecting the switches and renewing, PC2 gets an address from the pool."],
    },
    make: (b) => {
      const s1 = b.sw("SW1", 260, 220);
      const s2 = b.sw("SW2", 620, 220);
      const srv = b.server("DHCP-Server", 260, 60, "192.168.50.10");
      srv.services!.dhcp.enabled = true;
      srv.services!.dhcp.pools = [{ name: "LAN", defaultRouter: "192.168.50.1", dns: "192.168.50.10", start: "192.168.50.100", mask: "255.255.255.0", max: 50 }];
      srv.syncServices();
      b.link(srv, "Fa0", s1, "Fa0/24");
      b.link(b.pc("PC1", 260, 400), "Fa0", s1, "Fa0/1");
      b.link(b.pc("PC2", 620, 400, undefined, "", "laptop"), "Fa0", s2, "Fa0/1");
      b.note(380, 60, "SW2 has no uplink. PC2 asks for DHCP and gets no answer… what address does it end up with?");
    },
  }),
  lab({
    id: "three-tier",
    title: "Three-tier campus (core, distribution, access)",
    summary: "A hierarchical campus: access switches, multilayer distribution switches and a routed core with OSPF.",
    level: "Advanced",
    category: "Fundamentals",
    objectives: ["1.6", "2.1", "2.2"],
    lesson: "topologies",
    guide: {
      goal: "See how a hierarchical (three-tier) design splits roles, and where layer 2 ends and layer 3 begins.",
      explain:
        "Access switches connect end devices and put them in VLANs. Distribution switches are the default gateways for those VLANs (SVIs), apply policy and route upward. The core moves traffic between distribution blocks as fast as possible over routed links. Smaller sites often merge core and distribution into a 'collapsed core'. Data centers use spine-and-leaf instead.",
      tasks: [
        "Trace from Staff-A to Staff-B with 'tracert 10.20.0.10'. Which devices answer?",
        "On Dist-1 run 'show ip interface brief' and 'show ip route'. Which routes are learned by OSPF (O)?",
        "On Core run 'show ip ospf neighbor'.",
        "Which devices are layer 2 only? Which route?",
      ],
      solution: [
        "tracert shows 10.10.0.1 (Dist-1 SVI), 10.0.1.1 (Core), 10.0.2.2 (Dist-2), then 10.20.0.10.",
        "Access-1 and Access-2 are layer 2 only; Dist-1, Dist-2 and Core route.",
      ],
    },
    make: (b) => {
      const core = b.router("Core", 420, 60);
      const d1 = b.mls("Dist-1", 220, 180);
      const d2 = b.mls("Dist-2", 620, 180);
      const a1 = b.sw("Access-1", 220, 300);
      const a2 = b.sw("Access-2", 620, 300);
      b.link(core, "Gi0/1", d1, "Gi1/0/1");
      b.link(core, "Gi0/2", d2, "Gi1/0/1");
      b.link(d1, "Gi1/0/2", a1, "Gi0/1");
      b.link(d2, "Gi1/0/2", a2, "Gi0/1");
      b.link(b.pc("Staff-A", 140, 430, "10.10.0.10", "10.10.0.1"), "Fa0", a1, "Fa0/1");
      b.link(b.pc("Staff-A2", 300, 430, "10.10.0.11", "10.10.0.1", "laptop"), "Fa0", a1, "Fa0/2");
      b.link(b.pc("Staff-B", 540, 430, "10.20.0.10", "10.20.0.1"), "Fa0", a2, "Fa0/1");
      b.link(b.server("Files", 700, 430, "10.20.0.20", "10.20.0.1"), "Fa0", a2, "Fa0/2");
      b.ios(core, `interface Gi0/1
        ip address 10.0.1.1 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.2.1 255.255.255.252
        no shutdown
        router ospf 1
        router-id 1.1.1.1
        network 10.0.0.0 0.0.255.255 area 0`);
      for (const [d, v, n] of [[d1, 10, 1], [d2, 20, 2]] as const) {
        b.ios(d, `ip routing
          vlan ${v}
          name USERS${v}
          interface Gi1/0/1
          no switchport
          ip address 10.0.${n}.2 255.255.255.252
          interface Gi1/0/2
          switchport mode trunk
          interface vlan ${v}
          ip address 10.${v}.0.1 255.255.255.0
          no shutdown
          router ospf 1
          router-id ${n + 1}.${n + 1}.${n + 1}.${n + 1}
          network 10.0.${n}.0 0.0.0.3 area 0
          network 10.${v}.0.0 0.0.0.255 area 0`);
      }
      for (const [a, v] of [[a1, 10], [a2, 20]] as const) {
        b.ios(a, `vlan ${v}
          name USERS${v}
          interface range Fa0/1 - 2
          switchport mode access
          switchport access vlan ${v}
          interface Gi0/1
          switchport mode trunk`);
      }
      b.note(40, 30, "Core: fast routed backbone. Distribution: VLAN gateways + policy. Access: where users plug in.");
    },
  }),

  // --------------------------------------------------------------- Switching
  lab({
    id: "trunk-native-vlan",
    title: "Trunks between switches and the native VLAN",
    summary: "Two switches share VLANs 10 and 20 over an 802.1Q trunk with native VLAN 99.",
    level: "Intermediate",
    category: "Switching",
    objectives: ["2.2"],
    lesson: "vlans",
    guide: {
      goal: "Carry several VLANs over one link with 802.1Q tags, and understand the untagged native VLAN.",
      explain:
        "An access port belongs to one VLAN and sends untagged frames. A trunk carries many VLANs and adds a 4-byte 802.1Q tag holding the VLAN ID, except for the native VLAN, whose frames cross untagged. Both ends of a trunk must agree on the native VLAN. Best practice is to move it off VLAN 1 to an unused VLAN (here 99) and allow only the VLANs that are needed.",
      tasks: [
        "On SW1 run 'show vlan brief' and 'show interfaces trunk'.",
        "Ping Sales-2 (10.0.10.12) from Sales-1. It works across the trunk.",
        "Ping Eng-2 (10.0.20.12) from Sales-1. Why doesn't it work, even with the right mask?",
        "In Simulation mode, click a frame on the trunk link and find its 802.1Q tag.",
      ],
      solution: ["VLANs 10 and 20 are separate broadcast domains and subnets; without a router there is no path between them.", "Frames on the trunk carry VLAN 10 or 20 in the 802.1Q header. Native VLAN 99 frames would be untagged."],
    },
    make: (b) => {
      const s1 = b.sw("SW1", 260, 200);
      const s2 = b.sw("SW2", 600, 200);
      b.link(s1, "Gi0/1", s2, "Gi0/1");
      for (const s of [s1, s2]) {
        b.ios(s, `vlan 10
          name SALES
          vlan 20
          name ENG
          vlan 99
          name NATIVE
          interface Fa0/1
          switchport mode access
          switchport access vlan 10
          interface Fa0/2
          switchport mode access
          switchport access vlan 20
          interface Gi0/1
          switchport mode trunk
          switchport trunk native vlan 99
          switchport trunk allowed vlan 10,20,99`);
      }
      b.link(b.pc("Sales-1", 160, 380, "10.0.10.11"), "Fa0", s1, "Fa0/1");
      b.link(b.pc("Eng-1", 340, 380, "10.0.20.11"), "Fa0", s1, "Fa0/2");
      b.link(b.pc("Sales-2", 520, 380, "10.0.10.12"), "Fa0", s2, "Fa0/1");
      b.link(b.pc("Eng-2", 700, 380, "10.0.20.12"), "Fa0", s2, "Fa0/2");
      b.note(300, 60, "Gi0/1 ↔ Gi0/1 is an 802.1Q trunk: VLAN 10, 20 tagged, native VLAN 99 untagged.");
    },
  }),
  lab({
    id: "l3switch-svi",
    title: "Inter-VLAN routing on a multilayer switch",
    summary: "SVIs on a layer 3 switch route between three VLANs without a separate router.",
    level: "Intermediate",
    category: "Switching",
    objectives: ["2.1", "2.2"],
    lesson: "inter-vlan-routing",
    guide: {
      goal: "Route between VLANs with switched virtual interfaces (SVIs) instead of router-on-a-stick.",
      explain:
        "A multilayer switch can route in hardware. Each 'interface vlan N' is a virtual router port for that VLAN and is the default gateway of its hosts. 'ip routing' turns routing on. Compared with router-on-a-stick there is no single trunk link to bottleneck.",
      tasks: [
        "On MLS1 run 'show ip interface brief' and 'show ip route'. Note the connected (C) routes.",
        "Ping from Staff1 to Voice1 and Printer.",
        "On MLS1 enter 'no ip routing' in configuration mode and try again. Then put it back.",
      ],
      solution: ["With ip routing on, all three VLANs reach each other through their SVIs. With 'no ip routing' the SVIs act like hosts and inter-VLAN traffic stops."],
    },
    make: (b) => {
      const m = b.mls("MLS1", 420, 120);
      b.ios(m, `ip routing
        vlan 10
        name STAFF
        vlan 20
        name VOICE
        vlan 30
        name PRINTERS
        interface range Gi1/0/1 - 2
        switchport mode access
        switchport access vlan 10
        interface Gi1/0/3
        switchport mode access
        switchport access vlan 20
        interface Gi1/0/4
        switchport mode access
        switchport access vlan 30
        interface vlan 10
        ip address 172.16.10.1 255.255.255.0
        no shutdown
        interface vlan 20
        ip address 172.16.20.1 255.255.255.0
        no shutdown
        interface vlan 30
        ip address 172.16.30.1 255.255.255.0
        no shutdown`);
      b.link(b.pc("Staff1", 160, 340, "172.16.10.11", "172.16.10.1"), "Fa0", m, "Gi1/0/1");
      b.link(b.pc("Staff2", 330, 340, "172.16.10.12", "172.16.10.1", "laptop"), "Fa0", m, "Gi1/0/2");
      b.link(b.pc("Voice1", 500, 340, "172.16.20.11", "172.16.20.1", "iot"), "Fa0", m, "Gi1/0/3");
      b.link(b.pc("Printer", 680, 340, "172.16.30.20", "172.16.30.1", "printer"), "Fa0", m, "Gi1/0/4");
      b.note(600, 40, "interface vlan 10/20/30 = default gateways. 'ip routing' makes the switch route between them.");
    },
  }),
  lab({
    id: "stp-root-election",
    title: "Spanning tree: choose the root bridge",
    summary: "An access switch won the root election. Move the root to the core switch.",
    level: "Intermediate",
    category: "Switching",
    objectives: ["2.2", "5.3"],
    lesson: "stp",
    guide: {
      goal: "Learn how STP elects a root bridge and assigns root, designated and blocked ports, and how to control it.",
      explain:
        "Every switch has a bridge ID: priority (default 32768, plus the VLAN number) followed by its MAC. The lowest bridge ID becomes the root. Every other switch picks its best path to the root (root port); each segment gets one designated port; the rest block to break loops. Leaving priorities at default lets the oldest switch with the lowest MAC become root, often a poor choice. Set the core's priority low (e.g. 4096 or 'root primary').",
      tasks: [
        "Run 'show spanning-tree' on every switch. Which is the root? Which port is blocking (amber light)?",
        "Make Core the root: on Core enter 'spanning-tree vlan 1 priority 4096'.",
        "Check 'show spanning-tree' again. Which port blocks now?",
        "Optionally give Access-Old 'spanning-tree vlan 1 priority 61440' so it never becomes root again.",
      ],
      hints: ["Lower priority wins. The value must be a multiple of 4096."],
      solution: [
        "At the start Access-Old is root because its priority is 8192.",
        "After 'spanning-tree vlan 1 priority 4096' on Core, Core becomes root, its ports become designated, and the blocked port moves to the Access-Old ↔ Dist link.",
      ],
    },
    make: (b) => {
      const core = b.sw("Core", 420, 80);
      const dist = b.sw("Dist", 640, 260);
      const old = b.sw("Access-Old", 200, 260);
      b.link(core, "Gi0/1", dist, "Gi0/1");
      b.link(core, "Gi0/2", old, "Gi0/1");
      b.link(old, "Gi0/2", dist, "Gi0/2");
      b.ios(old, "spanning-tree vlan 1 priority 8192");
      b.link(b.pc("PC1", 120, 420, "10.0.0.1"), "Fa0", old, "Fa0/1");
      b.link(b.pc("PC2", 720, 420, "10.0.0.2"), "Fa0", dist, "Fa0/1");
      b.note(620, 40, "Who is the root bridge? Should it be the old access switch? Lowest bridge ID (priority + MAC) wins.");
    },
  }),
  lab({
    id: "portfast-bpduguard",
    title: "PortFast and BPDU Guard",
    summary: "Edge ports come up instantly with PortFast. BPDU Guard shuts any port that hears another switch.",
    level: "Intermediate",
    category: "Switching",
    objectives: ["2.2", "4.3"],
    lesson: "stp",
    guide: {
      goal: "Speed up end-device ports and protect spanning tree from rogue switches.",
      explain:
        "A normal port spends 30 seconds in listening and learning before it forwards. PortFast skips that on ports that lead to end devices. Because a PortFast port could create a loop if someone plugs in a switch, BPDU Guard puts the port in err-disabled state the moment a BPDU arrives.",
      tasks: [
        "On SW1 run 'show running-config' and find the PortFast and BPDU Guard settings on Fa0/1–Fa0/10.",
        "Connect the spare switch 'Rogue' to SW1 Fa0/5 (drag a cable).",
        "Look at the link light and run 'show interfaces status' and 'show logging'... or watch the console messages.",
        "Remove the cable and bring the port back with 'interface fa0/5', 'shutdown', 'no shutdown'.",
      ],
      solution: ["As soon as Rogue sends a BPDU, SW1 logs %SPANTREE-2-BLOCK_BPDUGUARD and %PM-4-ERR_DISABLE, and Fa0/5 shows err-disabled.", "shutdown / no shutdown (after removing the rogue switch) recovers the port."],
    },
    make: (b) => {
      const sw = b.sw("SW1", 400, 160);
      b.ios(sw, `interface range Fa0/1 - 10
        switchport mode access
        spanning-tree portfast
        spanning-tree bpduguard enable`);
      b.link(b.pc("PC1", 220, 340, "10.1.1.11"), "Fa0", sw, "Fa0/1");
      b.link(b.pc("PC2", 400, 340, "10.1.1.12"), "Fa0", sw, "Fa0/2");
      b.sw("Rogue", 660, 340);
      b.note(560, 60, "Fa0/1–10: PortFast + BPDU Guard. Plug 'Rogue' into Fa0/5 and see what happens.");
    },
  }),
  lab({
    id: "jumbo-frames",
    title: "Jumbo frames for storage traffic",
    summary: "A storage server and a hypervisor use 9000-byte MTU through a jumbo-enabled switch.",
    level: "Intermediate",
    category: "Switching",
    objectives: ["2.2"],
    lesson: "ethernet",
    guide: {
      goal: "Understand MTU, jumbo frames and how to test the path with a large Don't Fragment ping.",
      explain:
        "Standard Ethernet carries up to 1500 bytes of payload (1518-byte frame). Jumbo frames carry up to ~9000 bytes, cutting overhead for storage (iSCSI, NFS) and backups. Every device on the path must allow the bigger size, otherwise the oversized frames are dropped and counted as giants. Test with 'ping -f -l 8972' (8972 data + 28 bytes of headers = 9000).",
      tasks: [
        "On SW1 run 'show system mtu'.",
        "From Hypervisor run 'ping -f -l 8000 10.50.0.20'. It succeeds.",
        "Look at 'show interfaces fa0/1' on SW1: MTU and the giants counter.",
        "Try from Office-PC: 'ping -f -l 8000 10.50.0.20'. What message do you get, and why?",
      ],
      solution: ["SW1 has 'system mtu jumbo 9000' and both servers have MTU 9000, so 8000-byte pings pass and no giants are counted.", "Office-PC's adapter MTU is 1500, so it refuses: 'Packet needs to be fragmented but DF set.'"],
    },
    make: (b) => {
      const sw = b.sw("SW1", 420, 180);
      b.ios(sw, "system mtu jumbo 9000");
      const hv = b.server("Hypervisor", 220, 360, "10.50.0.10");
      const st = b.server("Storage", 620, 360, "10.50.0.20");
      for (const h of [hv, st]) {
        h.nicConfig.mtu = 9000;
        h.applyNic();
      }
      b.link(hv, "Fa0", sw, "Fa0/1");
      b.link(st, "Fa0", sw, "Fa0/2");
      b.link(b.pc("Office-PC", 420, 360, "10.50.0.30"), "Fa0", sw, "Fa0/3");
      b.note(560, 60, "Hypervisor and Storage: MTU 9000. SW1: system mtu jumbo 9000. Test with ping -f -l 8000.");
    },
  }),
  lab({
    id: "cdp-lldp",
    title: "Map the network with CDP and LLDP",
    summary: "Discover neighbors, their ports and management addresses from the CLI.",
    level: "Beginner",
    category: "Switching",
    objectives: ["5.5", "3.1"],
    lesson: "troubleshooting-tools",
    guide: {
      goal: "Use neighbor discovery protocols to document an unknown network.",
      explain:
        "CDP (Cisco) and LLDP (IEEE 802.1AB) let directly connected devices announce their name, model, port, capabilities and management IP every 30–60 seconds. They are invaluable for building a physical diagram, but they also leak information, so turn them off on ports facing untrusted users.",
      tasks: [
        "Open SW-Core and run 'show cdp neighbors'. Note each neighbor, local port and remote port.",
        "Run 'show cdp neighbors detail' to find management IP addresses.",
        "Hop to each neighbor (or telnet to its IP) and repeat until you have mapped the whole network.",
      ],
      solution: ["SW-Core sees R-Edge on Gi0/1, SW-Floor1 on Fa0/1 and SW-Floor2 on Fa0/2. Management IPs: R-Edge 10.0.0.1, SW-Floor1 10.0.0.11, SW-Floor2 10.0.0.12."],
    },
    make: (b) => {
      const r = b.router("R-Edge", 420, 60);
      const c = b.sw("SW-Core", 420, 190);
      const f1 = b.sw("SW-Floor1", 220, 320);
      const f2 = b.sw("SW-Floor2", 620, 320);
      b.link(r, "Gi0/0", c, "Gi0/1");
      b.link(c, "Fa0/1", f1, "Gi0/1");
      b.link(c, "Fa0/2", f2, "Gi0/1");
      b.ios(r, `interface Gi0/0
        ip address 10.0.0.1 255.255.255.0
        no shutdown`);
      for (const [s, ip] of [[c, "10.0.0.10"], [f1, "10.0.0.11"], [f2, "10.0.0.12"]] as const) {
        b.ios(s, `interface vlan 1
          ip address ${ip} 255.255.255.0
          no shutdown
          ip default-gateway 10.0.0.1`);
      }
      b.link(b.pc("PC1", 160, 450, "10.0.0.101", "10.0.0.1"), "Fa0", f1, "Fa0/1");
      b.link(b.pc("PC2", 680, 450, "10.0.0.102", "10.0.0.1"), "Fa0", f2, "Fa0/1");
      b.note(600, 40, "Start at SW-Core: show cdp neighbors / show lldp neighbors (detail).");
    },
  }),

  // ----------------------------------------------------------------- Routing
  lab({
    id: "static-routes",
    title: "Static and default routes",
    summary: "Three routers in a row. Static routes in the middle, default routes at the edges.",
    level: "Beginner",
    category: "Routing",
    objectives: ["2.1"],
    lesson: "static-routes",
    guide: {
      goal: "Read a routing table and see how static and default routes get packets across several routers.",
      explain:
        "A router only knows its directly connected networks until you add routes. A static route says 'to reach this network, send to that next hop'. A default route (0.0.0.0/0, the 'gateway of last resort') matches anything without a more specific route, perfect for stub routers with only one way out.",
      tasks: [
        "On each router run 'show ip route'. Find the C, L, S and S* entries.",
        "From PC-A run 'tracert 192.168.3.10'.",
        "On R2 remove the route to 192.168.3.0 ('no ip route 192.168.3.0 255.255.255.0 10.0.23.2') and test again. Then add it back.",
      ],
      solution: ["R1 and R3 only have a default route toward R2. R2 has a specific static route to each LAN.", "tracert shows 192.168.1.1, 10.0.12.2, 10.0.23.2, 192.168.3.10."],
    },
    make: (b) => {
      const r1 = b.router("R1", 180, 160);
      const r2 = b.router("R2", 420, 160);
      const r3 = b.router("R3", 660, 160);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(r2, "Gi0/2", r3, "Gi0/2");
      b.link(b.pc("PC-A", 180, 340, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(b.pc("PC-C", 660, 340, "192.168.3.10", "192.168.3.1"), "Fa0", r3, "Gi0/0");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.1 255.255.255.252
        no shutdown
        ip route 0.0.0.0 0.0.0.0 10.0.12.2`);
      b.ios(r2, `interface Gi0/1
        ip address 10.0.12.2 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.23.1 255.255.255.252
        no shutdown
        ip route 192.168.1.0 255.255.255.0 10.0.12.1
        ip route 192.168.3.0 255.255.255.0 10.0.23.2`);
      b.ios(r3, `interface Gi0/0
        ip address 192.168.3.1 255.255.255.0
        no shutdown
        interface Gi0/2
        ip address 10.0.23.2 255.255.255.252
        no shutdown
        ip route 0.0.0.0 0.0.0.0 10.0.23.1`);
      b.note(300, 40, "R1, R3: default route (S*) to R2. R2: a static route to each LAN.");
    },
  }),
  lab({
    id: "route-selection",
    title: "Route selection: prefix length, AD and metric",
    summary: "OSPF, a floating static route and a more specific /25 compete for the same destination.",
    level: "Advanced",
    category: "Routing",
    objectives: ["2.1"],
    lesson: "routing-fundamentals",
    guide: {
      goal: "Predict which route a router uses when several match.",
      explain:
        "1) Longest prefix match always wins: a /25 beats a /24 no matter where it came from. 2) Between routes with the same prefix, the lowest administrative distance wins: connected 0, static 1, EIGRP 90, OSPF 110, RIP 120. A static route with a higher AD (here 250) is a 'floating' backup that only appears when the primary disappears. 3) Within one protocol, the lowest metric wins.",
      tasks: [
        "On R1 run 'show ip route'. Which route is used for 192.168.50.0/24, and which for 192.168.50.128/25?",
        "From PC1 run 'tracert 192.168.50.10' and 'tracert 192.168.50.200'. Compare the paths.",
        "Shut R1 Gi0/1 (the direct link). Check 'show ip route' again: where did the floating static come from?",
        "Bring Gi0/1 back up and wait for OSPF.",
      ],
      solution: [
        "192.168.50.0/24 via OSPF over the direct link (AD 110 beats the floating static at 250).",
        "192.168.50.128/25 via the static route through R3: the longer prefix wins over OSPF's /24.",
        "With Gi0/1 down the OSPF route disappears and the floating static (AD 250) via R3 is installed.",
      ],
    },
    make: (b) => {
      const r1 = b.router("R1", 200, 160);
      const r2 = b.router("R2", 640, 160);
      const r3 = b.router("R3", 420, 320);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(r1, "Gi0/2", r3, "Gi0/1");
      b.link(r3, "Gi0/2", r2, "Gi0/2");
      const sw = b.sw("SW2", 640, 40);
      b.link(r2, "Gi0/0", sw, "Gi0/1");
      b.link(b.pc("PC1", 60, 300, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(b.server("Low-Server", 520, 40, "192.168.50.10", "192.168.50.1"), "Fa0", sw, "Fa0/1");
      b.link(b.server("High-Server", 780, 40, "192.168.50.200", "192.168.50.1"), "Fa0", sw, "Fa0/2");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.1 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.13.1 255.255.255.252
        no shutdown
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 0
        network 192.168.1.0 0.0.0.255 area 0
        passive-interface Gi0/0
        exit
        ip route 192.168.50.0 255.255.255.0 10.0.13.2 250
        ip route 192.168.50.128 255.255.255.128 10.0.13.2`);
      b.ios(r2, `interface Gi0/0
        ip address 192.168.50.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.2 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.23.2 255.255.255.252
        no shutdown
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 0
        network 192.168.50.0 0.0.0.255 area 0
        passive-interface Gi0/0
        exit
        ip route 192.168.1.0 255.255.255.0 10.0.23.1 250`);
      b.ios(r3, `interface Gi0/1
        ip address 10.0.13.2 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.23.1 255.255.255.252
        no shutdown
        ip route 192.168.50.0 255.255.255.0 10.0.23.2
        ip route 192.168.1.0 255.255.255.0 10.0.13.1`);
      b.note(40, 30, "Longest prefix first, then lowest AD, then lowest metric. Floating static = AD 250.");
    },
  }),
  lab({
    id: "rip",
    title: "RIP version 2",
    summary: "Distance-vector routing by hop count between three routers.",
    level: "Intermediate",
    category: "Routing",
    objectives: ["2.1"],
    lesson: "dynamic-routing",
    guide: {
      goal: "See a distance-vector protocol share routes and measure distance in hops.",
      explain:
        "RIP routers send their whole routing table to neighbors every 30 seconds (RIPv2 to 224.0.0.9). The metric is hop count, and 16 means unreachable, so RIP only suits small networks. Turn off auto-summary so subnets of the same major network are advertised correctly. AD is 120.",
      tasks: [
        "On R1 run 'show ip route rip'. What is the metric to 192.168.3.0? (the number after the slash in [120/2])",
        "Run 'show ip protocols' on R2.",
        "Unplug the R2–R3 link and watch how long R1 takes to lose the route.",
      ],
      solution: ["R1 reaches 192.168.3.0 with [120/2]: AD 120, two hops.", "RIP has slow convergence: routes time out after 180 seconds without updates (invalid timer)."],
    },
    make: (b) => {
      const rs = [b.router("R1", 180, 160), b.router("R2", 420, 160), b.router("R3", 660, 160)];
      b.link(rs[0], "Gi0/1", rs[1], "Gi0/1");
      b.link(rs[1], "Gi0/2", rs[2], "Gi0/2");
      const wan = [
        "interface Gi0/1\nip address 10.0.12.1 255.255.255.252\nno shutdown",
        "interface Gi0/1\nip address 10.0.12.2 255.255.255.252\nno shutdown\ninterface Gi0/2\nip address 10.0.23.1 255.255.255.252\nno shutdown",
        "interface Gi0/2\nip address 10.0.23.2 255.255.255.252\nno shutdown",
      ];
      rs.forEach((r, i) => {
        const n = i + 1;
        b.link(b.pc(`PC${n}`, 180 + i * 240, 340, `192.168.${n}.10`, `192.168.${n}.1`), "Fa0", r, "Gi0/0");
        b.ios(r, `interface Gi0/0
          ip address 192.168.${n}.1 255.255.255.0
          no shutdown
          ${wan[i]}
          router rip
          version 2
          no auto-summary
          network 10.0.0.0
          network 192.168.${n}.0
          passive-interface Gi0/0`);
      });
      b.note(300, 40, "RIPv2: metric = hop count (max 15), updates every 30 s to 224.0.0.9, AD 120.");
    },
  }),
  lab({
    id: "eigrp",
    title: "EIGRP across a triangle",
    summary: "Advanced distance-vector routing with bandwidth and delay as the metric.",
    level: "Intermediate",
    category: "Routing",
    objectives: ["2.1", "CCNA"],
    lesson: "dynamic-routing",
    guide: {
      goal: "Form EIGRP neighbors, read EIGRP routes and see the metric prefer the faster path.",
      explain:
        "EIGRP is Cisco's advanced distance-vector protocol. Neighbors exchange full updates once, then only changes. Its metric combines the slowest bandwidth and the total delay along the path. AD is 90 for internal routes. Every router in the domain must use the same autonomous system number.",
      tasks: [
        "On R1 run 'show ip eigrp neighbors' and 'show ip route eigrp'.",
        "Note the path R1 uses to reach 192.168.3.0. The R1–R3 link is a slow serial line.",
        "Shut R1 Gi0/1 and see EIGRP switch to the serial path.",
      ],
      solution: ["R1 prefers R1→R2→R3 over Gigabit links instead of the direct 1.544 Mb/s serial link, because EIGRP's metric uses bandwidth and delay, not hop count."],
    },
    make: (b) => {
      const r1 = b.router("R1", 200, 120);
      const r2 = b.router("R2", 640, 120);
      const r3 = b.router("R3", 420, 320);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(r2, "Gi0/2", r3, "Gi0/2");
      b.link(r1, "Se0/0/0", r3, "Se0/0/0", "serial");
      const pcs: [typeof r1, number, number, number][] = [[r1, 1, 60, 240], [r2, 2, 780, 240], [r3, 3, 420, 460]];
      for (const [r, n, x, y] of pcs) b.link(b.pc(`PC${n}`, x, y, `192.168.${n}.10`, `192.168.${n}.1`), "Fa0", r, "Gi0/0");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.1 255.255.255.252
        no shutdown
        interface Se0/0/0
        ip address 10.0.13.1 255.255.255.252
        clock rate 1536000
        no shutdown
        router eigrp 100
        network 10.0.0.0 0.0.255.255
        network 192.168.1.0`);
      b.ios(r2, `interface Gi0/0
        ip address 192.168.2.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.2 255.255.255.252
        no shutdown
        interface Gi0/2
        ip address 10.0.23.1 255.255.255.252
        no shutdown
        router eigrp 100
        network 10.0.0.0 0.0.255.255
        network 192.168.2.0`);
      b.ios(r3, `interface Gi0/0
        ip address 192.168.3.1 255.255.255.0
        no shutdown
        interface Gi0/2
        ip address 10.0.23.2 255.255.255.252
        no shutdown
        interface Se0/0/0
        ip address 10.0.13.2 255.255.255.252
        no shutdown
        router eigrp 100
        network 10.0.0.0 0.0.255.255
        network 192.168.3.0`);
      b.note(40, 20, "EIGRP AS 100. Metric = bandwidth + delay, so two Gigabit hops beat one T1 serial hop.");
    },
  }),
  lab({
    id: "static-nat",
    title: "Static NAT: publish an internal server",
    summary: "An outside client reaches a private web server through a one-to-one NAT mapping.",
    level: "Intermediate",
    category: "Routing",
    objectives: ["2.1", "1.7"],
    lesson: "nat",
    guide: {
      goal: "Map a private address to a public one so the Internet can reach an inside server.",
      explain:
        "Private addresses (10/8, 172.16/12, 192.168/16) are not routed on the Internet. Static NAT permanently maps one inside local address to one inside global (public) address in both directions, which is how you publish a server. PAT (NAT overload) instead lets many inside hosts share one public address for outbound traffic.",
      tasks: [
        "On Remote-PC open the Web Browser and go to 203.0.113.5.",
        "On Edge run 'show ip nat translations'. Identify inside local, inside global and outside addresses.",
        "On ISP run 'show ip route' and 'show arp'. Which MAC does the ISP use for 203.0.113.5?",
        "From Remote-PC try to ping 192.168.1.100 directly. Why does it fail?",
      ],
      solution: [
        "The static entry maps 192.168.1.100 ↔ 203.0.113.5. Edge answers ARP for 203.0.113.5 on its outside interface, so the ISP router delivers that traffic to it.",
        "The ISP has no route to 192.168.1.0/24 (private addresses are never routed on the Internet), so only the public address works.",
      ],
    },
    make: (b) => {
      const r = b.router("Edge", 400, 160);
      const isp = b.router("ISP", 660, 160);
      const sw = b.sw("SW1", 200, 260);
      const web = b.server("Web", 120, 400, "192.168.1.100", "192.168.1.1");
      web.services!.http.files["index.html"] = WEB("Company web site", "<p>Served from 192.168.1.100, published as 203.0.113.5 by static NAT.</p>");
      b.link(web, "Fa0", sw, "Fa0/1");
      b.link(b.pc("Staff", 280, 400, "192.168.1.10", "192.168.1.1"), "Fa0", sw, "Fa0/2");
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(r, "Gi0/1", isp, "Gi0/1");
      b.link(isp, "Gi0/0", b.pc("Remote-PC", 660, 340, "198.51.100.50", "198.51.100.1", "laptop"), "Fa0");
      b.ios(r, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        ip nat inside
        no shutdown
        interface Gi0/1
        description Internet (public block 203.0.113.0/29)
        ip address 203.0.113.2 255.255.255.248
        ip nat outside
        no shutdown
        ip route 0.0.0.0 0.0.0.0 203.0.113.1
        ip nat inside source static 192.168.1.100 203.0.113.5`);
      b.ios(isp, `interface Gi0/1
        ip address 203.0.113.1 255.255.255.248
        no shutdown
        interface Gi0/0
        ip address 198.51.100.1 255.255.255.0
        no shutdown`);
      b.note(560, 40, "ip nat inside source static 192.168.1.100 203.0.113.5. Browse to 203.0.113.5 from Remote-PC.");
    },
  }),
  lab({
    id: "serial-wan",
    title: "Serial WAN link with PPP",
    summary: "Two branch routers joined by a T1 serial line. The DCE end provides the clock.",
    level: "Intermediate",
    category: "Routing",
    objectives: ["1.5", "2.1", "CCNA"],
    lesson: "cabling-media",
    guide: {
      goal: "Bring up a point-to-point serial WAN link and compare HDLC and PPP encapsulation.",
      explain:
        "Leased lines use serial interfaces. One end (DCE, normally the provider's equipment, here R1) must supply clocking with 'clock rate'. Both ends must use the same layer 2 encapsulation: Cisco HDLC (default) or PPP, which adds authentication (PAP/CHAP) and link negotiation.",
      tasks: [
        "On R1 run 'show interfaces serial0/0/0' and find DCE, the clock rate and the encapsulation.",
        "Ping between HQ-PC and Branch-PC.",
        "On R2 change the encapsulation to HDLC ('encapsulation hdlc') and watch the line protocol go down. Change it back.",
      ],
      solution: ["R1 is DCE with clock rate 64000 and PPP. A mismatch (PPP on one end, HDLC on the other) keeps the line protocol down."],
    },
    make: (b) => {
      const r1 = b.router("R1-HQ", 240, 160);
      const r2 = b.router("R2-Branch", 600, 160);
      b.link(r1, "Se0/0/0", r2, "Se0/0/0", "serial");
      b.link(b.pc("HQ-PC", 240, 340, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(b.pc("Branch-PC", 600, 340, "192.168.2.10", "192.168.2.1"), "Fa0", r2, "Gi0/0");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Se0/0/0
        encapsulation ppp
        ip address 10.0.0.1 255.255.255.252
        clock rate 64000
        no shutdown
        ip route 192.168.2.0 255.255.255.0 10.0.0.2`);
      b.ios(r2, `interface Gi0/0
        ip address 192.168.2.1 255.255.255.0
        no shutdown
        interface Se0/0/0
        encapsulation ppp
        ip address 10.0.0.2 255.255.255.252
        no shutdown
        ip route 0.0.0.0 0.0.0.0 10.0.0.1`);
      b.note(300, 40, "R1-HQ Se0/0/0 is the DCE end (clock rate 64000). Both ends: encapsulation ppp.");
    },
  }),

  // ---------------------------------------------------------------- Services
  lab({
    id: "dhcp-router",
    title: "DHCP server on a router",
    summary: "R1 hands out addresses with exclusions, a gateway, DNS and a lease time.",
    level: "Intermediate",
    category: "Services",
    objectives: ["3.5"],
    lesson: "dhcp",
    guide: {
      goal: "Configure and verify a DHCP scope: pool, exclusions, options and leases.",
      explain:
        "DHCP follows DORA: Discover (broadcast), Offer, Request, Acknowledge. A scope (pool) defines the range, and options such as the default gateway (option 3) and DNS server (option 6). Exclusions keep addresses for static devices like routers, servers and printers. A reservation always gives one MAC the same address.",
      tasks: [
        "On PC1 run 'ipconfig /all'. Which address, gateway, DNS server and DHCP server did it get?",
        "On R1 run 'show ip dhcp binding' and 'show running-config | section dhcp' (or just show running-config).",
        "Why did no PC get an address between .1 and .20?",
        "In Simulation mode, run 'ipconfig /release' and 'ipconfig /renew' on a PC and follow DORA.",
      ],
      solution: ["Exclusions 192.168.10.1–192.168.10.20 keep the router, server and printer addresses out of the pool, so clients start at .21.", "The DNS option points at 192.168.10.5 and the gateway at 192.168.10.1."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 200);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      const dns = b.server("DNS", 680, 200, "192.168.10.5", "192.168.10.1");
      dns.services!.dns.enabled = true;
      dns.services!.dns.records = [{ name: "printer.office.lan", type: "A", value: "192.168.10.9" }];
      b.link(dns, "Fa0", sw, "Fa0/24");
      b.link(b.pc("Printer", 160, 200, "192.168.10.9", "192.168.10.1", "printer", "255.255.255.0", "192.168.10.5"), "Fa0", sw, "Fa0/23");
      for (let i = 0; i < 3; i++) b.link(b.pc(`PC${i + 1}`, 220 + i * 200, 360, undefined, "", i === 2 ? "laptop" : "pc"), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 192.168.10.1 255.255.255.0
        no shutdown
        ip dhcp excluded-address 192.168.10.1 192.168.10.20
        ip dhcp pool OFFICE
        network 192.168.10.0 255.255.255.0
        default-router 192.168.10.1
        dns-server 192.168.10.5
        domain-name office.lan
        lease 2`);
      b.note(600, 30, "Pool OFFICE: 192.168.10.0/24, excluded .1–.20, gateway .1, DNS .5, lease 2 days.");
    },
  }),
  lab({
    id: "dhcp-relay",
    title: "DHCP relay with ip helper-address",
    summary: "A central DHCP server serves a remote subnet through the router.",
    level: "Intermediate",
    category: "Services",
    objectives: ["3.5"],
    lesson: "dhcp",
    guide: {
      goal: "Let clients on one subnet get addresses from a DHCP server on another subnet.",
      explain:
        "DHCP Discover is a broadcast and routers do not forward broadcasts. 'ip helper-address' on the router interface facing the clients turns those broadcasts into unicasts to the server, and fills in the relay agent address (giaddr) so the server picks the right pool.",
      tasks: [
        "On Client1 run 'ipconfig /all'. Note the DHCP server address: it is on a different subnet.",
        "On R1 find 'ip helper-address' in 'show running-config'.",
        "Look at DHCP-Server → Services → DHCP: there is a pool for each subnet.",
        "Follow a DHCP exchange in Simulation mode after 'ipconfig /renew'.",
      ],
      solution: ["R1 Gi0/0 has 'ip helper-address 10.99.0.10', so DHCP from 10.1.0.0/24 is relayed to the server, which uses the pool starting at 10.1.0.100 because the giaddr is 10.1.0.1."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 120);
      const s1 = b.sw("Users-SW", 220, 260);
      const s2 = b.sw("Servers-SW", 640, 260);
      b.link(r, "Gi0/0", s1, "Gi0/1");
      b.link(r, "Gi0/1", s2, "Gi0/1");
      const srv = b.server("DHCP-Server", 640, 400, "10.99.0.10", "10.99.0.1");
      srv.services!.dhcp.enabled = true;
      srv.services!.dhcp.pools = [{ name: "USERS", defaultRouter: "10.1.0.1", dns: "10.99.0.10", start: "10.1.0.100", mask: "255.255.255.0", max: 100 }];
      srv.syncServices();
      b.link(srv, "Fa0", s2, "Fa0/1");
      for (let i = 0; i < 2; i++) b.link(b.pc(`Client${i + 1}`, 140 + i * 160, 400), "Fa0", s1, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 10.1.0.1 255.255.255.0
        ip helper-address 10.99.0.10
        no shutdown
        interface Gi0/1
        ip address 10.99.0.1 255.255.255.0
        no shutdown`);
      b.note(80, 30, "Clients: 10.1.0.0/24. DHCP server: 10.99.0.10. R1 Gi0/0 relays with ip helper-address.");
    },
  }),
  lab({
    id: "syslog",
    title: "Centralized logging with syslog",
    summary: "Routers and switches send their log messages to a syslog server.",
    level: "Intermediate",
    category: "Services",
    objectives: ["3.3"],
    lesson: "monitoring",
    guide: {
      goal: "Collect device logs in one place and read syslog severity levels.",
      explain:
        "Syslog (UDP 514) carries log messages from network devices to a collector. Each message has a facility and a severity from 0 (emergency) to 7 (debug); %LINK-3-UPDOWN is severity 3 (error), %LINEPROTO-5-UPDOWN is 5 (notice). A central server keeps history after a device reboots and lets you correlate events across devices, together with SNMP traps and NTP-synced timestamps.",
      tasks: [
        "On R1 shut and re-enable Gi0/1 ('interface gi0/1', 'shutdown', 'no shutdown').",
        "Open Syslog-Server → Services → Syslog and read the entries.",
        "Find the 'logging host' line in R1's and SW1's running-config.",
        "Unplug PC1 from SW1 and look for SW1's message on the server.",
      ],
      solution: ["Both devices have 'logging host 192.168.1.50', so link and line-protocol changes appear on the server with the sending device's address."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 100);
      const sw = b.sw("SW1", 420, 240);
      const srv = b.server("Syslog-Server", 680, 380, "192.168.1.50", "192.168.1.1");
      srv.services!.syslog.enabled = true;
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(srv, "Fa0", sw, "Fa0/24");
      b.link(b.pc("PC1", 220, 380, "192.168.1.10", "192.168.1.1"), "Fa0", sw, "Fa0/1");
      b.link(r, "Gi0/1", b.pc("Lab-PC", 700, 100, "192.168.2.10", "192.168.2.1"), "Fa0");
      b.ios(r, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 192.168.2.1 255.255.255.0
        no shutdown
        logging host 192.168.1.50`);
      b.ios(sw, `interface vlan 1
        ip address 192.168.1.2 255.255.255.0
        no shutdown
        ip default-gateway 192.168.1.1
        logging host 192.168.1.50`);
      b.note(120, 40, "R1 and SW1 log to 192.168.1.50 (UDP 514). Cause some link changes and read the server's log.");
    },
  }),
  lab({
    id: "ssh-management",
    title: "Secure remote management with SSH",
    summary: "R1 only accepts SSH with a local username. Telnet is refused.",
    level: "Intermediate",
    category: "Services",
    objectives: ["3.6", "4.3", "1.4"],
    lesson: "vpn-remote-access",
    guide: {
      goal: "Manage a router in-band securely and understand why Telnet is avoided.",
      explain:
        "Telnet (TCP 23) sends everything, including passwords, in clear text. SSH (TCP 22) encrypts the session. On IOS, SSH needs a hostname, a domain name, an RSA key ('crypto key generate rsa'), a local user, and the VTY lines set to 'transport input ssh' and 'login local'. Out-of-band management (a console cable or a separate management network) is the backup when in-band access fails.",
      tasks: [
        "From Admin-PC try 'telnet 10.0.0.1'. It is refused.",
        "Now run 'ssh -l admin 10.0.0.1' and log in with password 'Cisco123'.",
        "Inside the SSH session run 'show ip ssh' and 'show running-config' and find the VTY settings.",
      ],
      solution: ["'line vty 0 4 / transport input ssh / login local' only allows SSH with a local account. Username admin, password Cisco123."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 120);
      const sw = b.sw("SW1", 420, 260);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(b.pc("Admin-PC", 260, 400, "10.0.0.10", "10.0.0.1"), "Fa0", sw, "Fa0/1");
      b.ios(r, `hostname R1
        ip domain-name lab.local
        username admin privilege 15 secret Cisco123
        crypto key generate rsa modulus 2048
        ip ssh version 2
        line vty 0 4
        transport input ssh
        login local
        exit
        interface Gi0/0
        ip address 10.0.0.1 255.255.255.0
        no shutdown`);
      b.note(560, 60, "R1: SSH only. User admin / Cisco123. Try telnet first, then ssh -l admin 10.0.0.1.");
    },
  }),

  // ---------------------------------------------------------------- Security
  lab({
    id: "port-security",
    title: "Port security",
    summary: "Sticky MAC addresses lock each desk port to its PC. Plug in a stranger and see the port shut.",
    level: "Intermediate",
    category: "Security",
    objectives: ["4.3", "2.2"],
    lesson: "port-security",
    guide: {
      goal: "Limit which devices may use a switch port and see the violation modes in action.",
      explain:
        "Port security limits the number of MAC addresses on an access port and can learn them automatically ('sticky'). On a violation the port either shuts down into err-disabled (default), drops the frames and logs (restrict) or silently drops (protect). It stops casual rogue devices and MAC flooding, though MAC addresses can be spoofed, so 802.1X is stronger.",
      tasks: [
        "On SW1 run 'show port-security' and 'show port-security interface fa0/2'.",
        "Delete the cable between PC2 and SW1 and connect Visitor-Laptop to Fa0/2 instead.",
        "Wait a moment, then check 'show interfaces status' and 'show port-security interface fa0/2'.",
        "Recover: put PC2 back and use 'shutdown' / 'no shutdown' on Fa0/2.",
      ],
      solution: ["Fa0/2 only allows PC2's sticky MAC. Visitor-Laptop's first frame causes a violation and Fa0/2 goes err-disabled (Secure-shutdown)."],
    },
    make: (b) => {
      const sw = b.sw("SW1", 420, 160);
      const p1 = b.pc("PC1", 220, 340, "10.0.0.11");
      const p2 = b.pc("PC2", 420, 340, "10.0.0.12");
      b.link(p1, "Fa0", sw, "Fa0/1");
      b.link(p2, "Fa0", sw, "Fa0/2");
      b.pc("Visitor-Laptop", 660, 340, "10.0.0.99", "", "laptop");
      const mac = (h: Host) => h.nic.mac.replace(/:/g, "").replace(/(.{4})(.{4})(.{4})/, "$1.$2.$3");
      b.ios(sw, `interface range Fa0/1 - 2
        switchport mode access
        switchport port-security
        switchport port-security maximum 1
        switchport port-security mac-address sticky
        interface Fa0/1
        switchport port-security mac-address sticky ${mac(p1)}
        interface Fa0/2
        switchport port-security mac-address sticky ${mac(p2)}`);
      b.note(560, 40, "Fa0/1–2: port security, max 1 sticky MAC, violation shutdown. Swap PC2 for Visitor-Laptop.");
    },
  }),
  lab({
    id: "acl-standard",
    title: "Standard ACL: keep guests out of the server LAN",
    summary: "A standard access list placed close to the destination blocks one subnet.",
    level: "Intermediate",
    category: "Security",
    objectives: ["4.3"],
    lesson: "acls",
    guide: {
      goal: "Write, apply and verify a standard ACL.",
      explain:
        "Standard ACLs (1–99, 1300–1999) match only the source address, so place them close to the destination. Entries are checked top to bottom, first match wins, and every ACL ends with an invisible 'deny any'. Wildcard masks are inverted subnet masks: 0.0.0.255 matches a /24.",
      tasks: [
        "On R1 run 'show access-lists' and 'show ip interface' / 'show running-config' to see where ACL 10 is applied.",
        "Ping 192.168.30.10 from Staff1 (works) and from Guest1 (fails).",
        "Check 'show access-lists' again: the match counters went up.",
        "Can Guest1 still reach Staff1? Why?",
      ],
      solution: ["ACL 10: deny 192.168.20.0 0.0.0.255, permit any, applied outbound on Gi0/2 (server LAN). Guests can still reach staff because the ACL only filters traffic leaving toward the servers."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 160);
      b.link(r, "Gi0/0", b.pc("Staff1", 160, 320, "192.168.10.10", "192.168.10.1"), "Fa0");
      b.link(r, "Gi0/1", b.pc("Guest1", 420, 360, "192.168.20.10", "192.168.20.1", "laptop"), "Fa0");
      b.link(r, "Gi0/2", b.server("Server", 680, 320, "192.168.30.10", "192.168.30.1"), "Fa0");
      b.ios(r, `interface Gi0/0
        ip address 192.168.10.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 192.168.20.1 255.255.255.0
        no shutdown
        interface Gi0/2
        ip address 192.168.30.1 255.255.255.0
        no shutdown
        access-list 10 remark Block guests from servers
        access-list 10 deny 192.168.20.0 0.0.0.255
        access-list 10 permit any
        interface Gi0/2
        ip access-group 10 out`);
      b.note(560, 40, "ACL 10 out on Gi0/2: deny 192.168.20.0/24, permit any. (Implicit deny any at the end!)");
    },
  }),
  lab({
    id: "acl-extended",
    title: "Extended ACL: allow the web, block the rest",
    summary: "Guests may browse the server (HTTP/HTTPS) but cannot ping it or reach staff.",
    level: "Advanced",
    category: "Security",
    objectives: ["4.3", "1.4"],
    lesson: "acls",
    guide: {
      goal: "Filter by protocol and port with an extended ACL placed close to the source.",
      explain:
        "Extended ACLs (100–199, 2000–2699 or named) match protocol, source, destination and ports, so they can sit close to the source and drop unwanted traffic early. 'eq 80' matches HTTP, 'eq 443' HTTPS. Remember return traffic: here the ACL is inbound on the guest interface, so replies from the server are not affected.",
      tasks: [
        "On Guest1 open the Web Browser to 192.168.30.10 (works) and https://192.168.30.10 (works).",
        "Ping 192.168.30.10 and 192.168.10.10 from Guest1 (both fail).",
        "On R1 run 'show access-lists GUEST-IN' and read the counters.",
        "Change the ACL so guests can also ping the server (hint: insert 'permit icmp ... echo' before the deny).",
      ],
      solution: [
        "GUEST-IN permits tcp from 192.168.20.0/24 to host 192.168.30.10 eq 80 and eq 443, then denies everything else (explicit deny ip any any log).",
        "To allow ping: 'ip access-list extended GUEST-IN', '15 permit icmp 192.168.20.0 0.0.0.255 host 192.168.30.10 echo'.",
      ],
    },
    make: (b) => {
      const r = b.router("R1", 420, 160);
      b.link(r, "Gi0/0", b.pc("Staff1", 160, 320, "192.168.10.10", "192.168.10.1"), "Fa0");
      b.link(r, "Gi0/1", b.pc("Guest1", 420, 360, "192.168.20.10", "192.168.20.1", "laptop"), "Fa0");
      const srv = b.server("Server", 680, 320, "192.168.30.10", "192.168.30.1");
      srv.services!.http.files["index.html"] = WEB("Guest portal", "<p>Guests may reach this page over HTTP and HTTPS only.</p>");
      b.link(r, "Gi0/2", srv, "Fa0");
      b.ios(r, `interface Gi0/0
        ip address 192.168.10.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 192.168.20.1 255.255.255.0
        no shutdown
        interface Gi0/2
        ip address 192.168.30.1 255.255.255.0
        no shutdown
        ip access-list extended GUEST-IN
        10 permit tcp 192.168.20.0 0.0.0.255 host 192.168.30.10 eq 80
        20 permit tcp 192.168.20.0 0.0.0.255 host 192.168.30.10 eq 443
        30 deny ip any any
        exit
        interface Gi0/1
        ip access-group GUEST-IN in`);
      b.note(560, 40, "GUEST-IN (in on Gi0/1): permit web to 192.168.30.10, deny everything else.");
    },
  }),
  lab({
    id: "screened-subnet",
    title: "Screened subnet (DMZ)",
    summary: "A public web server in a DMZ. The Internet reaches the DMZ, never the inside LAN.",
    level: "Advanced",
    category: "Security",
    objectives: ["4.3", "1.2", "2.1"],
    lesson: "security-concepts",
    guide: {
      goal: "Build three security zones (inside, screened subnet, outside) with NAT and ACLs.",
      explain:
        "A screened subnet (DMZ) holds servers that must be reachable from the Internet. Traffic rules: outside → DMZ only on the published ports; outside → inside never; inside → anywhere; DMZ → inside never, so a compromised web server can't reach the LAN. The inside uses PAT to share the public address, and the DMZ server is published with static NAT.",
      tasks: [
        "From Internet-PC browse to 198.51.100.10 (the DMZ server's public address). It works.",
        "From Internet-PC ping 198.51.100.10: blocked (only web is allowed).",
        "From Inside-PC browse to 172.16.0.10 and to 198.51.100.200 (the Internet server). Both work.",
        "From DMZ-Web ping 192.168.1.10. Blocked: the DMZ can't start connections to the inside.",
        "On Edge read 'show access-lists' and 'show ip nat translations'.",
      ],
      solution: [
        "DMZ-OUT (out on Gi0/2) only lets HTTP/HTTPS and ICMP replies into the DMZ, plus anything from the inside.",
        "INSIDE-OUT (out on Gi0/0) only lets replies (TCP established and ICMP echo-reply) into the inside, so new connections from the DMZ or the Internet are denied.",
        "NAT: static 172.16.0.10 ↔ 198.51.100.10 and PAT for 192.168.1.0/24 on Gi0/1.",
      ],
    },
    make: (b) => {
      const r = b.router("Edge", 420, 180);
      const isw = b.sw("Inside-SW", 160, 300);
      const dsw = b.sw("DMZ-SW", 420, 360);
      b.link(r, "Gi0/0", isw, "Gi0/1");
      b.link(r, "Gi0/2", dsw, "Gi0/1");
      b.link(b.pc("Inside-PC", 100, 440, "192.168.1.10", "192.168.1.1"), "Fa0", isw, "Fa0/1");
      const web = b.server("DMZ-Web", 420, 480, "172.16.0.10", "172.16.0.1");
      web.services!.http.files["index.html"] = WEB("Public web server", "<p>Hosted in the screened subnet (DMZ).</p>");
      b.link(web, "Fa0", dsw, "Fa0/1");
      const isp = b.sw("Internet", 700, 180);
      b.link(r, "Gi0/1", isp, "Gi0/1");
      b.link(b.pc("Internet-PC", 620, 340, "198.51.100.50", "198.51.100.1", "laptop"), "Fa0", isp, "Fa0/1");
      b.link(b.server("Internet-Server", 780, 340, "198.51.100.200", "198.51.100.1"), "Fa0", isp, "Fa0/2");
      b.ios(r, `interface Gi0/0
        description INSIDE
        ip address 192.168.1.1 255.255.255.0
        ip nat inside
        no shutdown
        interface Gi0/2
        description DMZ
        ip address 172.16.0.1 255.255.255.0
        ip nat inside
        no shutdown
        interface Gi0/1
        description OUTSIDE
        ip address 198.51.100.1 255.255.255.0
        ip nat outside
        no shutdown
        access-list 1 permit 192.168.1.0 0.0.0.255
        ip nat inside source list 1 interface Gi0/1 overload
        ip nat inside source static 172.16.0.10 198.51.100.10
        ip access-list extended DMZ-OUT
        10 permit ip 192.168.1.0 0.0.0.255 any
        20 permit tcp any host 172.16.0.10 eq 80
        30 permit tcp any host 172.16.0.10 eq 443
        40 permit icmp any any echo-reply
        50 deny ip any any
        exit
        ip access-list extended INSIDE-OUT
        10 permit tcp any any established
        20 permit icmp any any echo-reply
        30 permit udp any any
        40 deny ip any any
        exit
        interface Gi0/2
        ip access-group DMZ-OUT out
        interface Gi0/0
        ip access-group INSIDE-OUT out`);
      b.note(40, 30, "Zones: INSIDE (trusted), DMZ (screened subnet), OUTSIDE (untrusted). DMZ-Web is published as 198.51.100.10.");
    },
  }),
];

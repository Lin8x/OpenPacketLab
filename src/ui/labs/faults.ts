// Troubleshooting labs: each network is broken on purpose. The guide explains
// the symptom; the solution stays hidden until the learner asks for it.

import { lab, type B, type Sample } from "./builder";
import type { Router } from "../../engine/devices/router";

const METHOD = "Use the troubleshooting method: identify the problem, theorize a cause, test it, plan and apply the fix, verify, then document.";

/** Two switches, one PC per side, used by several physical-layer labs. */
function twoSwitches(b: B, opts: { pcs?: number } = {}) {
  const s1 = b.sw("SW1", 260, 200);
  const s2 = b.sw("SW2", 600, 200);
  const n = opts.pcs ?? 2;
  const left = Array.from({ length: n }, (_, i) => b.pc(`PC${i + 1}`, 160 + i * 140, 380, `192.168.1.${11 + i}`, "192.168.1.1"));
  const right = Array.from({ length: n }, (_, i) => b.pc(`PC${n + i + 1}`, 520 + i * 140, 380, `192.168.1.${11 + n + i}`, "192.168.1.1"));
  left.forEach((h, i) => b.link(h, "Fa0", s1, `Fa0/${i + 1}`));
  right.forEach((h, i) => b.link(h, "Fa0", s2, `Fa0/${i + 1}`));
  return { s1, s2, left, right };
}

function gw(b: B, r: Router, iface: string, ip: string, mask = "255.255.255.0") {
  b.ios(r, `interface ${iface}\nip address ${ip} ${mask}\nno shutdown`);
}

export const FAULT_LABS: Sample[] = [
  // ---------------------------------------------------- Physical / interface
  lab({
    id: "fault-duplex-mismatch",
    title: "Duplex mismatch: slow, lossy uplink",
    summary: "Users say the network is slow and pings drop now and then. Late collisions, runts and CRC errors.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "2.2", "5.4"],
    lesson: "ethernet-errors",
    guide: {
      goal: "Users on SW2 complain that file copies to PC1 are slow and some pings time out. Find out why and fix it.",
      explain:
        "Auto-negotiation only works when both ends take part. If one side is hard-coded to 100/full, the other side can still sense the speed but not the duplex and falls back to half duplex. The half-duplex side thinks frames arriving while it sends are collisions; after the first 64 bytes they count as late collisions. The full-duplex side receives the cut-off frames as runts and CRC errors. Result: a link that is up but slow and lossy.",
      tasks: [
        "From PC3 run 'ping -n 20 192.168.1.11'. Note the loss.",
        "On SW1 and SW2 run 'show interfaces gi0/1'. Compare duplex, speed and the error counters (runts, CRC, collisions, late collision).",
        "Run 'show interfaces counters errors' and 'show interfaces status' on both switches.",
        "Watch the console: CDP reports '%CDP-4-DUPLEX_MISMATCH'.",
        "Fix the configuration, clear the counters ('clear counters') and test again.",
      ],
      hints: ["Which end has a manual 'speed' and 'duplex' in its running-config?", "Best practice: auto/auto on both ends, or hard-code both ends the same."],
      solution: [
        "SW1 Gi0/1 is hard-coded 'speed 100' and 'duplex full'. SW2 Gi0/1 is auto, so it falls back to 100 Mb/s half duplex.",
        "SW2 shows collisions and late collisions; SW1 shows runts and CRC errors.",
        "Fix: on SW1 'interface gi0/1', 'speed auto', 'duplex auto' (or set SW2 to 100/full too). The link renegotiates to 1000/full and the errors stop.",
      ],
    },
    make: (b) => {
      const { s1, s2 } = twoSwitches(b);
      b.link(s1, "Gi0/1", s2, "Gi0/1");
      b.ios(s1, `interface Gi0/1
        speed 100
        duplex full`);
      b.note(300, 40, "Ticket #1042: \"Copying files to PC1 from the second floor is really slow, and ping drops now and then.\"");
    },
  }),
  lab({
    id: "fault-speed-mismatch",
    title: "Speed mismatch: gateway unreachable",
    summary: "The cable is fine but the link to the router never comes up.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "2.2"],
    lesson: "ethernet-errors",
    guide: {
      goal: "Nobody can reach the Internet router after someone 'optimized' the uplink settings. Get the link up.",
      explain:
        "When both ends of an Ethernet link are forced to different speeds, there is nothing to negotiate and the link stays down (notconnect / down down). Unlike a duplex mismatch, a speed mismatch is never silent.",
      tasks: [
        "Ping the gateway 10.0.0.1 from PC1.",
        "Look at the link lights between R1 and SW1.",
        "Run 'show interfaces status' on SW1 and 'show interfaces gi0/0' on R1. Compare the speed settings.",
        "Fix it and verify with a ping.",
      ],
      solution: [
        "R1 Gi0/0 is forced to 'speed 100', SW1 Gi0/1 to 'speed 1000'. Both also have duplex full, so no negotiation happens and the link is down.",
        "Fix: set both to auto ('speed auto', 'duplex auto'), or make both ends the same speed.",
      ],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      for (let i = 0; i < 2; i++) b.link(b.pc(`PC${i + 1}`, 300 + i * 240, 380, `10.0.0.${11 + i}`, "10.0.0.1"), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 10.0.0.1 255.255.255.0
        speed 100
        duplex full
        no shutdown`);
      b.ios(sw, `interface Gi0/1
        speed 1000
        duplex full`);
      b.note(560, 60, "Ticket: \"After last night's maintenance nobody can get out to the Internet.\"");
    },
  }),
  lab({
    id: "fault-giants",
    title: "Giants: backup job fails, ping works",
    summary: "Small pings work, but the backup server's large transfers vanish. The switch counts giants.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "2.2"],
    lesson: "ethernet-errors",
    guide: {
      goal: "The nightly backup between Backup-Server and File-Server fails even though a normal ping works. Find the frame-size problem.",
      explain:
        "A giant is a frame larger than the interface accepts (over 1518 bytes, or 1522 with an 802.1Q tag, at the default 1500-byte MTU). Giants appear when hosts use jumbo frames but a switch in the path does not, or when MTUs differ along a path. The receiving interface drops the frame and increases its 'giants' and 'input errors' counters.",
      tasks: [
        "From Backup-Server run 'ping 10.20.0.20' (works), then 'ping -f -l 8000 10.20.0.20' (fails).",
        "On SW1 run 'show interfaces fa0/1' and find the giants counter. Also try 'show interfaces counters errors'.",
        "Compare the MTU of the servers (IP Configuration → Adapter, or 'ipconfig /all') with 'show system mtu' on SW1.",
        "Fix it two different ways and decide which is better.",
      ],
      solution: [
        "Both servers use MTU 9000 (jumbo frames), but SW1 still has the default system MTU of 1500, so every frame over 1518 bytes is dropped as a giant.",
        "Fix A (keep jumbo frames): on SW1 'configure terminal', 'system mtu jumbo 9000'.",
        "Fix B: set both servers' MTU back to 1500.",
      ],
    },
    make: (b) => {
      const sw = b.sw("SW1", 420, 180);
      const a = b.server("Backup-Server", 220, 360, "10.20.0.10");
      const c = b.server("File-Server", 620, 360, "10.20.0.20");
      for (const h of [a, c]) {
        h.nicConfig.mtu = 9000;
        h.applyNic();
      }
      b.link(a, "Fa0", sw, "Fa0/1");
      b.link(c, "Fa0", sw, "Fa0/2");
      b.link(b.pc("Admin-PC", 420, 360, "10.20.0.30"), "Fa0", sw, "Fa0/3");
      b.note(560, 50, "Ticket: \"Backups have failed every night since we enabled jumbo frames on the servers.\"");
    },
  }),
  lab({
    id: "fault-crc-runts",
    title: "CRC errors and runts: bad cabling",
    summary: "Two links have physical problems. Use the counters and the cable tester to find them.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "5.5", "1.5"],
    lesson: "physical-issues",
    guide: {
      goal: "Some users see intermittent packet loss. Find the damaged cables using interface counters, then confirm with a cable tester.",
      explain:
        "Every Ethernet frame ends with a frame check sequence (FCS). If interference (EMI), crosstalk, attenuation from a run over 100 m, or a badly crimped connector corrupts bits, the receiver's CRC check fails and it drops the frame, counting a CRC error. Fragments shorter than 64 bytes are runts. Steadily increasing CRC errors on one port with no collisions points to layer 1: the cable, connector, patch panel or transceiver.",
      tasks: [
        "Ping across the network (e.g. PC1 → PC4 with 'ping -n 30 192.168.1.14') and note the loss.",
        "On both switches run 'show interfaces counters errors'. Which ports have FCS errors or runts?",
        "Run 'clear counters', generate traffic again and see which counters keep increasing.",
        "Select a suspicious link on the canvas and use 'Test cable' in the inspector.",
        "Fix the faulty cables with 'Replace cable' in the inspector (or delete and redraw the link) and verify.",
      ],
      hints: ["Look at the receiving side: CRC errors are counted where the damaged frame arrives.", "Check PC-side counters too with 'netstat -e'."],
      solution: [
        "The SW1–SW2 uplink suffers from interference (EMI): CRC errors on Gi0/1 at both ends.",
        "The PC2–SW1 cable has a bad termination: runts and CRC errors on SW1 Fa0/2 and on PC2.",
        "Replacing both cables (or re-terminating them and moving the uplink away from the power cables) stops the errors.",
      ],
    },
    make: (b) => {
      const { s1, s2, left } = twoSwitches(b);
      b.link(s1, "Gi0/1", s2, "Gi0/1", undefined, "emi");
      // Re-cable PC2 with a badly terminated patch lead.
      b.net.disconnect(left[1].nic.link!.id);
      b.link(left[1], "Fa0", s1, "Fa0/2", undefined, "bad-termination");
      b.note(260, 40, "Ticket: \"The network keeps hiccuping, and PC2 is the worst.\" The uplink runs above the ceiling next to the lighting ballasts.");
    },
  }),
  lab({
    id: "fault-wrong-cable",
    title: "Wrong cable type",
    summary: "Two links are dark. The ports are fine, the cables are not.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "1.5"],
    lesson: "cabling-media",
    guide: {
      goal: "The new switch and a direct PC-to-PC link never came up. Find out why.",
      explain:
        "Copper Ethernet sends on one pair and receives on another. A straight-through cable joins unlike devices (PC ↔ switch), a crossover joins like devices (switch ↔ switch, PC ↔ PC, router ↔ PC) so that transmit meets receive. Modern ports with auto-MDIX fix this automatically; these lab switches have it disabled, so TX/RX end up transposed and the link stays down.",
      tasks: [
        "Look at the link lights. Which links are red?",
        "Select each red link and read its cable type and status in the inspector.",
        "Replace the wrong cables with the right type (delete the link, choose the cable tool, connect again).",
      ],
      solution: [
        "SW1 ↔ SW2 uses a straight-through cable: two switches need a crossover.",
        "Lab-A ↔ Lab-B (PC to PC) uses a straight-through cable: two PCs need a crossover.",
        "Recable both with crossover cables and the links come up.",
      ],
    },
    make: (b) => {
      const s1 = b.sw("SW1", 260, 160);
      const s2 = b.sw("SW2", 600, 160);
      b.link(s1, "Gi0/1", s2, "Gi0/1", "straight");
      b.link(b.pc("PC1", 260, 320, "10.0.0.11"), "Fa0", s1, "Fa0/1");
      b.link(b.pc("PC2", 600, 320, "10.0.0.12"), "Fa0", s2, "Fa0/1");
      const la = b.pc("Lab-A", 300, 460, "10.9.9.1", "", "laptop");
      const lb = b.pc("Lab-B", 560, 460, "10.9.9.2", "", "laptop");
      b.link(la, "Fa0", lb, "Fa0", "straight");
      b.note(330, 40, "Ticket: \"Installed the new switch and set up a test link between two laptops. Neither works.\"");
    },
  }),
  lab({
    id: "fault-admin-down",
    title: "Administratively down",
    summary: "One subnet is unreachable and a desk port is dead. Nothing is broken, just switched off.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "5.5"],
    lesson: "common-issues",
    guide: {
      goal: "PC3 cannot reach anything, and nobody can reach the 192.168.20.0 network. Find the disabled interfaces.",
      explain:
        "'administratively down' means someone typed 'shutdown' on the interface. 'down/down' means no physical link (cable, far end, speed). 'up/down' means layer 1 is fine but layer 2 is not (encapsulation, keepalives). Always read both the status and the protocol column of 'show ip interface brief'.",
      tasks: [
        "On R1 run 'show ip interface brief'.",
        "On SW1 run 'show interfaces status'.",
        "Bring the interfaces up and verify from PC1 and PC3.",
      ],
      solution: ["R1 Gi0/1 is administratively down: 'interface gi0/1', 'no shutdown'.", "SW1 Fa0/3 is disabled: 'interface fa0/3', 'no shutdown'."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const s1 = b.sw("SW1", 240, 220);
      const s2 = b.sw("SW2", 620, 220);
      b.link(r, "Gi0/0", s1, "Gi0/1");
      b.link(r, "Gi0/1", s2, "Gi0/1");
      for (let i = 0; i < 3; i++) b.link(b.pc(`PC${i + 1}`, 120 + i * 130, 380, `192.168.10.${11 + i}`, "192.168.10.1"), "Fa0", s1, `Fa0/${i + 1}`);
      b.link(b.server("Server", 620, 380, "192.168.20.10", "192.168.20.1"), "Fa0", s2, "Fa0/1");
      gw(b, r, "Gi0/0", "192.168.10.1");
      b.ios(r, `interface Gi0/1
        ip address 192.168.20.1 255.255.255.0
        shutdown`);
      b.ios(s1, `interface Fa0/3
        shutdown`);
      b.note(560, 40, "Ticket: \"PC3 has no network at all, and the server is unreachable for everyone.\"");
    },
  }),
  lab({
    id: "fault-err-disabled",
    title: "Err-disabled port",
    summary: "A desk port shut itself down after someone plugged in their own device.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.2", "4.3"],
    lesson: "port-security",
    guide: {
      goal: "A user swapped the office PC for a personal laptop and now has no network, even after plugging the PC back in. Find out why and restore service.",
      explain:
        "err-disabled is a protective shutdown triggered by the switch itself: a port-security violation, BPDU Guard, UDLD, link flapping and others. The port stays down until an administrator fixes the cause and does 'shutdown' then 'no shutdown' (or err-disable recovery is configured).",
      tasks: [
        "On SW1 run 'show interfaces status'. Which port is err-disabled?",
        "Run 'show port-security interface fa0/2' and look at the console messages.",
        "Remove the personal laptop, reconnect Desk-PC2, then recover the port.",
      ],
      solution: [
        "Fa0/2 allows one sticky MAC (Desk-PC2). The personal laptop triggered a violation in shutdown mode, so the port is err-disabled (psecure-violation).",
        "Fix: connect Desk-PC2 again, then 'interface fa0/2', 'shutdown', 'no shutdown'.",
      ],
    },
    make: (b) => {
      const sw = b.sw("SW1", 420, 160);
      const p1 = b.pc("Desk-PC1", 220, 340, "10.0.0.11", "10.0.0.1");
      const p2 = b.pc("Desk-PC2", 420, 460, "10.0.0.12", "10.0.0.1");
      const lap = b.pc("Personal-Laptop", 420, 340, "10.0.0.12", "10.0.0.1", "laptop");
      b.link(p1, "Fa0", sw, "Fa0/1");
      const mac = (m: string) => m.replace(/:/g, "").replace(/(.{4})(.{4})(.{4})/, "$1.$2.$3");
      b.ios(sw, `interface range Fa0/1 - 2
        switchport mode access
        switchport port-security
        switchport port-security mac-address sticky
        interface Fa0/1
        switchport port-security mac-address sticky ${mac(p1.nic.mac)}
        interface Fa0/2
        switchport port-security mac-address sticky ${mac(p2.nic.mac)}`);
      b.link(lap, "Fa0", sw, "Fa0/2");
      b.net.advance(100);
      b.note(600, 60, "Ticket: \"I used my own laptop for an hour. Now even my work PC won't connect.\"");
    },
  }),

  // ------------------------------------------------------------- Switching
  lab({
    id: "fault-wrong-vlan",
    title: "Incorrect VLAN assignment",
    summary: "A new accounting PC can't reach the accounting server, but everyone else can.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.2"],
    lesson: "vlans",
    guide: {
      goal: "Acct-PC3 was just installed and cannot reach the accounting server. Its IP settings are correct.",
      explain: "An access port belongs to exactly one VLAN. Plug a device into a port in the wrong VLAN and it lands in a different broadcast domain: its ARP requests never reach the hosts it expects, even though its IP settings look right.",
      tasks: ["Ping 10.10.0.100 from Acct-PC3 and from Acct-PC1.", "On SW1 run 'show vlan brief' and 'show interfaces status'.", "Fix the port and verify."],
      solution: ["Fa0/3 is in VLAN 20 (SALES) instead of VLAN 10 (ACCOUNTING). Fix: 'interface fa0/3', 'switchport access vlan 10'."],
    },
    make: (b) => {
      const sw = b.sw("SW1", 420, 160);
      b.ios(sw, `vlan 10
        name ACCOUNTING
        vlan 20
        name SALES
        interface range Fa0/1 - 2
        switchport mode access
        switchport access vlan 10
        interface Fa0/3
        switchport mode access
        switchport access vlan 20
        interface Fa0/24
        switchport mode access
        switchport access vlan 10
        interface Fa0/10
        switchport mode access
        switchport access vlan 20`);
      for (let i = 0; i < 3; i++) b.link(b.pc(`Acct-PC${i + 1}`, 160 + i * 150, 340, `10.10.0.${11 + i}`), "Fa0", sw, `Fa0/${i + 1}`);
      b.link(b.server("Acct-Server", 700, 160, "10.10.0.100"), "Fa0", sw, "Fa0/24");
      b.link(b.pc("Sales-PC", 660, 340, "10.20.0.11", "", "laptop"), "Fa0", sw, "Fa0/10");
      b.note(160, 40, "Ticket: \"New hire in Accounting (Acct-PC3) can't open the accounting app on Acct-Server.\"");
    },
  }),
  lab({
    id: "fault-native-vlan",
    title: "Native VLAN mismatch",
    summary: "CDP complains about the trunk, and traffic leaks between VLANs.",
    level: "Advanced",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.2", "4.2"],
    lesson: "vlans",
    guide: {
      goal: "The console on both switches keeps printing a CDP warning, and a security audit found that a PC in one VLAN can reach a PC in another VLAN on the other switch.",
      explain:
        "Untagged frames on a trunk belong to the native VLAN. If SW1 uses native VLAN 1 and SW2 uses native VLAN 99, SW1's untagged VLAN 1 frames are received by SW2 as VLAN 99, silently joining two different VLANs. It also enables VLAN hopping attacks. CDP detects it and logs %CDP-4-NATIVE_VLAN_MISMATCH.",
      tasks: [
        "Read the console messages on SW1 (open its CLI and wait up to 30 seconds).",
        "Run 'show interfaces trunk' on both switches.",
        "From Mgmt-PC (VLAN 1 on SW1) ping 10.99.0.20 (Parking-PC, VLAN 99 on SW2). It works, and it shouldn't.",
        "Fix the native VLAN so both ends match, then test again.",
      ],
      solution: ["SW1 Gi0/1 uses native VLAN 1, SW2 Gi0/1 uses native VLAN 99. Fix: on SW1 'interface gi0/1', 'switchport trunk native vlan 99' (and create VLAN 99). Then VLAN 1 and VLAN 99 are separate again."],
    },
    make: (b) => {
      const s1 = b.sw("SW1", 260, 200);
      const s2 = b.sw("SW2", 600, 200);
      b.link(s1, "Gi0/1", s2, "Gi0/1");
      b.ios(s1, `vlan 10
        name USERS
        interface Fa0/1
        switchport mode access
        switchport access vlan 10
        interface Gi0/1
        switchport mode trunk`);
      b.ios(s2, `vlan 10
        name USERS
        vlan 99
        name PARKING
        interface Fa0/1
        switchport mode access
        switchport access vlan 10
        interface Fa0/2
        switchport mode access
        switchport access vlan 99
        interface Gi0/1
        switchport mode trunk
        switchport trunk native vlan 99`);
      b.link(b.pc("User-1", 160, 380, "10.10.0.11"), "Fa0", s1, "Fa0/1");
      b.link(b.pc("Mgmt-PC", 340, 380, "10.99.0.10"), "Fa0", s1, "Fa0/2");
      b.link(b.pc("User-2", 520, 380, "10.10.0.12"), "Fa0", s2, "Fa0/1");
      b.link(b.pc("Parking-PC", 700, 380, "10.99.0.20", "", "laptop"), "Fa0", s2, "Fa0/2");
      b.note(260, 40, "Audit finding: Mgmt-PC (VLAN 1 on SW1) can reach Parking-PC (VLAN 99 on SW2). Also see the CDP warnings.");
    },
  }),
  lab({
    id: "fault-trunk-allowed",
    title: "VLAN missing from the trunk",
    summary: "VLAN 10 works across switches, VLAN 20 doesn't.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.2"],
    lesson: "vlans",
    guide: {
      goal: "Engineering PCs on different switches can't reach each other; Sales PCs can.",
      explain: "A trunk only carries the VLANs in its allowed list. 'switchport trunk allowed vlan 10' replaces the whole list; to add a VLAN later use 'switchport trunk allowed vlan add 20'. Forgetting the 'add' keyword is a classic outage.",
      tasks: ["Ping Sales-2 from Sales-1 (works) and Eng-2 from Eng-1 (fails).", "Run 'show interfaces trunk' on both switches and compare 'Vlans allowed and active'.", "Fix it without removing VLAN 10."],
      solution: ["SW1 Gi0/1 only allows VLAN 10. Fix: 'interface gi0/1', 'switchport trunk allowed vlan add 20'."],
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
          interface Fa0/1
          switchport mode access
          switchport access vlan 10
          interface Fa0/2
          switchport mode access
          switchport access vlan 20
          interface Gi0/1
          switchport mode trunk`);
      }
      b.ios(s1, `interface Gi0/1
        switchport trunk allowed vlan 10`);
      b.link(b.pc("Sales-1", 160, 380, "10.0.10.11"), "Fa0", s1, "Fa0/1");
      b.link(b.pc("Eng-1", 340, 380, "10.0.20.11"), "Fa0", s1, "Fa0/2");
      b.link(b.pc("Sales-2", 520, 380, "10.0.10.12"), "Fa0", s2, "Fa0/1");
      b.link(b.pc("Eng-2", 700, 380, "10.0.20.12"), "Fa0", s2, "Fa0/2");
      b.note(260, 40, "Ticket: \"Since yesterday's change Engineering can't share files between floors. Sales is fine.\"");
    },
  }),
  lab({
    id: "fault-broadcast-storm",
    title: "Broadcast storm: spanning tree disabled",
    summary: "Three switches in a loop with STP turned off. The network melts down.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.2", "5.4"],
    lesson: "stp",
    guide: {
      goal: "The whole office network went down right after a technician added a redundant link. Stop the storm.",
      explain:
        "Ethernet frames have no TTL. With a physical loop and no spanning tree, every broadcast (ARP, DHCP) circulates forever and multiplies at each switch: a broadcast storm. MAC tables flap, CPU and links saturate, and nothing works. STP blocks one port to break the loop logically while keeping the redundant cable for failover.",
      tasks: [
        "Ping between PCs. Notice the storm warning and the flood of frames in Simulation mode.",
        "On a switch run 'show spanning-tree'.",
        "Stop the storm the quick way (remove a link) and then the right way (turn STP back on: 'spanning-tree vlan 1' in configuration mode on every switch).",
        "Check which port STP blocks.",
      ],
      solution: [
        "All three switches have 'no spanning-tree vlan 1'. Re-enable it with 'spanning-tree vlan 1' on SW1, SW2 and SW3.",
        "STP elects a root and blocks one port (amber) in the triangle, ending the storm while keeping the redundancy.",
      ],
    },
    make: (b) => {
      const s1 = b.sw("SW1", 420, 80);
      const s2 = b.sw("SW2", 240, 280);
      const s3 = b.sw("SW3", 600, 280);
      for (const s of [s1, s2, s3]) b.ios(s, "no spanning-tree vlan 1");
      b.link(s1, "Gi0/1", s2, "Gi0/1");
      b.link(s1, "Gi0/2", s3, "Gi0/1");
      b.link(s2, "Gi0/2", s3, "Gi0/2");
      b.link(b.pc("PC1", 120, 420, "10.0.0.1"), "Fa0", s2, "Fa0/1");
      b.link(b.pc("PC2", 720, 420, "10.0.0.2"), "Fa0", s3, "Fa0/1");
      b.note(600, 40, "Ticket: \"Everything stopped right after we added the SW2–SW3 cable for redundancy.\"");
    },
  }),

  // ----------------------------------------------------------- IP / services
  lab({
    id: "fault-default-gateway",
    title: "Wrong default gateway",
    summary: "PC2 reaches its neighbors but nothing beyond the router.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3"],
    lesson: "common-issues",
    guide: {
      goal: "PC2 can print to the local printer but can't reach the server in the other subnet. PC1 can.",
      explain: "Hosts send anything outside their own subnet to the default gateway. A wrong or missing gateway breaks only remote traffic, which makes it look like a routing or server problem. Always check 'ipconfig' first.",
      tasks: ["Ping PC1 and then 10.2.0.10 from PC2.", "Compare 'ipconfig' on PC1 and PC2.", "Run 'tracert 10.2.0.10' on both.", "Fix PC2."],
      solution: ["PC2's default gateway is 10.1.0.254, which does not exist. Set it to 10.1.0.1 (R1 Gi0/0)."],
    },
    make: (b) => {
      const r = b.router("R1", 560, 120);
      const sw = b.sw("SW1", 300, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(r, "Gi0/1", b.server("Server", 760, 260, "10.2.0.10", "10.2.0.1"), "Fa0");
      b.link(b.pc("PC1", 160, 380, "10.1.0.11", "10.1.0.1"), "Fa0", sw, "Fa0/1");
      b.link(b.pc("PC2", 300, 380, "10.1.0.12", "10.1.0.254"), "Fa0", sw, "Fa0/2");
      b.link(b.pc("Printer", 440, 380, "10.1.0.50", "10.1.0.1", "printer"), "Fa0", sw, "Fa0/3");
      gw(b, r, "Gi0/0", "10.1.0.1");
      gw(b, r, "Gi0/1", "10.2.0.1");
      b.note(120, 40, "Ticket: \"I can print but I can't reach the server. My colleague on PC1 can.\"");
    },
  }),
  lab({
    id: "fault-subnet-mask",
    title: "Incorrect subnet mask",
    summary: "One PC reaches some neighbors but not others, and not the gateway.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "1.7"],
    lesson: "subnetting",
    guide: {
      goal: "PC3 was configured by hand and behaves strangely: it reaches PC1 but not PC2, the gateway or the server.",
      explain:
        "The mask decides which addresses a host treats as local. With 255.255.255.240 (/28), PC3 at 192.168.1.3 thinks only .1–.14 are local. For other 'local' addresses it sends to the gateway, but its gateway (.254) is outside its /28, so it can't even ARP for it.",
      tasks: ["Ping 192.168.1.10 (PC1), 192.168.1.100 (PC2), 192.168.1.254 (gateway) and 10.0.0.10 from PC3.", "Run 'ipconfig' on PC3 and work out its network and broadcast address.", "Fix it."],
      solution: ["PC3 has mask 255.255.255.240, so its subnet is 192.168.1.0/28 (.1–.14): PC1 (.10) is local, PC2 (.100) and the gateway (.254) are not. Set the mask to 255.255.255.0."],
    },
    make: (b) => {
      const r = b.router("R1", 560, 100);
      const sw = b.sw("SW1", 300, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(r, "Gi0/1", b.server("Server", 760, 260, "10.0.0.10", "10.0.0.1"), "Fa0");
      b.link(b.pc("PC1", 140, 380, "192.168.1.10", "192.168.1.254"), "Fa0", sw, "Fa0/1");
      b.link(b.pc("PC2", 300, 380, "192.168.1.100", "192.168.1.254"), "Fa0", sw, "Fa0/2");
      b.link(b.pc("PC3", 460, 380, "192.168.1.3", "192.168.1.254", "pc", "255.255.255.240"), "Fa0", sw, "Fa0/3");
      gw(b, r, "Gi0/0", "192.168.1.254");
      gw(b, r, "Gi0/1", "10.0.0.1");
      b.note(100, 40, "Ticket: \"PC3 can see PC1's shared folder but nothing else.\"");
    },
  }),
  lab({
    id: "fault-duplicate-ip",
    title: "Duplicate IP address",
    summary: "A new printer took a PC's address. Connections come and go.",
    level: "Beginner",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3"],
    lesson: "common-issues",
    guide: {
      goal: "PC1 reports an address conflict and its connections to the server keep breaking since the new printer arrived.",
      explain:
        "Two devices with the same IP fight over it: whichever answered ARP last wins, so traffic flips between them. Hosts detect conflicts with gratuitous ARP and Windows shows '(Duplicate)'. Routers log %IP-4-DUPADDR. Use DHCP reservations or exclusions to keep static devices out of the dynamic range.",
      tasks: ["Run 'ipconfig /all' on PC1.", "On R1 run 'show arp' and look at the console log.", "Find which device shares 192.168.1.10 (compare MAC addresses) and fix it."],
      solution: ["New-Printer was given 192.168.1.10, the same as PC1. Give the printer an unused address such as 192.168.1.50."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      gw(b, r, "Gi0/0", "192.168.1.1");
      b.link(b.pc("PC1", 220, 380, "192.168.1.10", "192.168.1.1"), "Fa0", sw, "Fa0/1");
      b.link(b.pc("PC2", 420, 380, "192.168.1.11", "192.168.1.1"), "Fa0", sw, "Fa0/2");
      b.link(b.pc("New-Printer", 620, 380, "192.168.1.10", "192.168.1.1", "printer"), "Fa0", sw, "Fa0/3");
      b.note(560, 40, "Ticket: \"Windows says there's an IP conflict on PC1, and it keeps dropping off.\"");
    },
  }),
  lab({
    id: "fault-dns",
    title: "DNS failure: works by IP, not by name",
    summary: "Clients reach the intranet by address but names don't resolve.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "3.5", "5.5"],
    lesson: "dns",
    guide: {
      goal: "Nobody can open intranet.corp, yet 'ping 10.0.0.53' works. Find the misconfiguration.",
      explain:
        "If a destination answers by IP but not by name, suspect DNS: the client's DNS server setting, the DNS server itself, a missing record, or a firewall blocking UDP/TCP 53. nslookup asks the configured server directly and shows which server answered.",
      tasks: ["On PC1 try 'ping intranet.corp' and 'ping 10.0.0.53'.", "Run 'ipconfig /all' and 'nslookup intranet.corp'.", "Find where clients get their DNS setting from and fix it there."],
      hints: ["The PCs use DHCP. Look at R1's DHCP pool."],
      solution: ["R1's DHCP pool hands out DNS server 10.0.0.99, which doesn't exist. Fix: 'ip dhcp pool LAN', 'dns-server 10.0.0.53', then 'ipconfig /renew' on the PCs."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      const dns = b.server("DNS-Web", 680, 360, "10.0.0.53", "10.0.0.1");
      dns.services!.dns.enabled = true;
      dns.services!.dns.records = [{ name: "intranet.corp", type: "A", value: "10.0.0.53" }];
      b.link(dns, "Fa0", sw, "Fa0/24");
      for (let i = 0; i < 2; i++) b.link(b.pc(`PC${i + 1}`, 200 + i * 200, 380), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 10.0.0.1 255.255.255.0
        no shutdown
        ip dhcp excluded-address 10.0.0.1 10.0.0.99
        ip dhcp pool LAN
        network 10.0.0.0 255.255.255.0
        default-router 10.0.0.1
        dns-server 10.0.0.99`);
      b.note(80, 40, "Ticket: \"intranet.corp doesn't load, but IT says the server is up.\"");
    },
  }),
  lab({
    id: "fault-dhcp-exhaustion",
    title: "DHCP pool exhausted",
    summary: "The first PCs get addresses, the rest fall back to APIPA.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "3.5"],
    lesson: "dhcp",
    guide: {
      goal: "New laptops in the meeting room get 169.254.x.x addresses while the older PCs work fine.",
      explain: "A DHCP scope has a fixed number of addresses. Once every address is leased, new clients get no offer and fall back to APIPA. Common causes: scope too small, too many exclusions, very long leases, or a rogue client grabbing addresses (DHCP starvation attack).",
      tasks: ["Run 'ipconfig' on every client.", "On R1 run 'show ip dhcp binding' and 'show ip dhcp pool'.", "Work out how many addresses the pool really offers, then fix it."],
      solution: ["The pool is 192.168.5.0/28 with .1–.10 excluded, leaving only .11–.14 (4 addresses) for 6 clients. Fix: widen the pool (e.g. 'network 192.168.5.0 255.255.255.0' and change R1 Gi0/0 to /24) or reduce the exclusions, then 'ipconfig /renew' on the clients."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 80);
      const sw = b.sw("SW1", 420, 200);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      for (let i = 0; i < 6; i++) b.link(b.pc(`Client${i + 1}`, 100 + i * 130, 360, undefined, "", i >= 4 ? "laptop" : "pc"), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 192.168.5.1 255.255.255.240
        no shutdown
        ip dhcp excluded-address 192.168.5.1 192.168.5.10
        ip dhcp pool MEETING
        network 192.168.5.0 255.255.255.240
        default-router 192.168.5.1`);
      b.note(560, 40, "Ticket: \"Laptops in the meeting room get a weird 169.254 address.\"");
    },
  }),
  lab({
    id: "fault-rogue-dhcp",
    title: "Rogue DHCP server",
    summary: "Someone plugged in a home router. Some clients get the wrong gateway.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "4.2", "3.5"],
    lesson: "dhcp",
    guide: {
      goal: "Some PCs can't reach the server while others can, and the broken ones have a gateway nobody recognizes.",
      explain:
        "Clients accept the first DHCP offer they hear, and a server on the local segment answers faster than the real one behind a relay. A rogue DHCP server, often a home router plugged in backwards or an attacker, can hand out a wrong gateway or DNS server: a denial of service or an on-path attack. DHCP snooping on switches only trusts offers from uplink ports; port security and NAC also help.",
      tasks: ["Run 'ipconfig /all' on each client and compare gateway and DHCP server.", "Find the device that is handing out 192.168.1.200-something addresses. The company's DHCP server is Server, behind R1.", "Remove it and renew the leases ('ipconfig /release' then 'ipconfig /renew')."],
      solution: ["Home-Router (192.168.1.250) runs a DHCP server handing out gateway 192.168.1.250 from 192.168.1.200 up. The real DHCP server is Server (10.0.0.10), reached through R1's ip helper-address. Disconnect Home-Router (or disable its DHCP service) and renew the clients so they get 192.168.1.100+ with gateway 192.168.1.1."],
    },
    make: (b) => {
      const r = b.router("R1", 300, 80);
      const sw = b.sw("SW1", 420, 200);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      const srv = b.server("Server", 120, 80, "10.0.0.10", "10.0.0.1");
      srv.services!.dhcp.enabled = true;
      srv.services!.dhcp.pools = [{ name: "LAN", defaultRouter: "192.168.1.1", dns: "10.0.0.10", start: "192.168.1.100", mask: "255.255.255.0", max: 100 }];
      srv.syncServices();
      b.link(r, "Gi0/1", srv, "Fa0");
      const rogue = b.server("Home-Router", 720, 200, "192.168.1.250");
      rogue.services!.dhcp.enabled = true;
      rogue.services!.dhcp.pools = [{ name: "home", defaultRouter: "192.168.1.250", dns: "192.168.1.250", start: "192.168.1.200", mask: "255.255.255.0", max: 20 }];
      rogue.syncServices();
      b.link(rogue, "Fa0", sw, "Fa0/24");
      for (let i = 0; i < 4; i++) b.link(b.pc(`PC${i + 1}`, 120 + i * 160, 380), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        ip helper-address 10.0.0.10
        no shutdown
        interface Gi0/1
        ip address 10.0.0.1 255.255.255.0
        no shutdown`);
      b.note(540, 40, "Ticket: \"Half of us can't reach the server since this morning.\" Someone brought a device from home…");
    },
  }),
  lab({
    id: "fault-dhcp-relay",
    title: "DHCP relay missing",
    summary: "Clients on the new floor get APIPA addresses. The DHCP server is fine.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "3.5"],
    lesson: "dhcp",
    guide: {
      goal: "The new floor's clients get 169.254.x.x. The central DHCP server already has a pool for their subnet.",
      explain: "DHCP Discover is a broadcast and stops at the router. Without 'ip helper-address' on the client-facing interface it never reaches a DHCP server on another subnet.",
      tasks: ["Run 'ipconfig' on a client.", "Check DHCP-Server → Services → DHCP: is there a pool for 10.1.0.0/24?", "Inspect R1's interface configuration and fix it.", "Renew the clients."],
      solution: ["R1 Gi0/0 has no helper address. Fix: 'interface gi0/0', 'ip helper-address 10.99.0.10', then 'ipconfig /renew' on the clients."],
    },
    make: (b) => {
      const r = b.router("R1", 420, 120);
      const s1 = b.sw("Floor2-SW", 220, 260);
      const s2 = b.sw("Servers-SW", 640, 260);
      b.link(r, "Gi0/0", s1, "Gi0/1");
      b.link(r, "Gi0/1", s2, "Gi0/1");
      const srv = b.server("DHCP-Server", 640, 400, "10.99.0.10", "10.99.0.1");
      srv.services!.dhcp.enabled = true;
      srv.services!.dhcp.pools = [{ name: "FLOOR2", defaultRouter: "10.1.0.1", dns: "10.99.0.10", start: "10.1.0.100", mask: "255.255.255.0", max: 100 }];
      srv.syncServices();
      b.link(srv, "Fa0", s2, "Fa0/1");
      for (let i = 0; i < 2; i++) b.link(b.pc(`Client${i + 1}`, 140 + i * 160, 400), "Fa0", s1, `Fa0/${i + 1}`);
      gw(b, r, "Gi0/0", "10.1.0.1");
      gw(b, r, "Gi0/1", "10.99.0.1");
      b.note(80, 30, "Ticket: \"Second floor just moved in. Every PC shows a 169.254 address.\"");
    },
  }),
  lab({
    id: "fault-acl-implicit-deny",
    title: "ACL implicit deny",
    summary: "An ACL meant to block one host blocks everybody.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "4.3"],
    lesson: "acls",
    guide: {
      goal: "The firewall rule was supposed to block only the old kiosk PC from the servers. Now nobody reaches them.",
      explain: "Every ACL ends with an invisible 'deny any'. An ACL with only deny entries therefore blocks everything. Always finish with the permits you need, and watch the match counters in 'show access-lists'.",
      tasks: ["Ping 10.50.0.10 from PC1 and from Kiosk.", "On R1 run 'show access-lists' and 'show running-config'.", "Fix the ACL so only the kiosk is blocked."],
      solution: ["ACL BLOCK-KIOSK only has 'deny host 192.168.1.66'; the implicit deny drops everything else. Fix: 'ip access-list standard BLOCK-KIOSK', 'permit any'."],
    },
    make: (b) => {
      const r = b.router("R1", 560, 120);
      const sw = b.sw("SW1", 300, 220);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(r, "Gi0/1", b.server("Server", 760, 260, "10.50.0.10", "10.50.0.1"), "Fa0");
      b.link(b.pc("PC1", 160, 380, "192.168.1.11", "192.168.1.1"), "Fa0", sw, "Fa0/1");
      b.link(b.pc("PC2", 300, 380, "192.168.1.12", "192.168.1.1"), "Fa0", sw, "Fa0/2");
      b.link(b.pc("Kiosk", 440, 380, "192.168.1.66", "192.168.1.1", "laptop"), "Fa0", sw, "Fa0/3");
      gw(b, r, "Gi0/0", "192.168.1.1");
      b.ios(r, `interface Gi0/1
        ip address 10.50.0.1 255.255.255.0
        no shutdown
        ip access-list standard BLOCK-KIOSK
        deny host 192.168.1.66
        exit
        interface Gi0/1
        ip access-group BLOCK-KIOSK out`);
      b.note(100, 40, "Change request: \"Block the kiosk (192.168.1.66) from the server network.\" Done… but now the help desk phones are ringing.");
    },
  }),

  // ----------------------------------------------------------------- Routing
  lab({
    id: "fault-missing-route",
    title: "Missing return route",
    summary: "Packets reach the far side but the replies have no way home.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.1", "5.5"],
    lesson: "static-routes",
    guide: {
      goal: "Branch users can't reach the HQ server. HQ says the route to the branch is in place.",
      explain: "Routing must work in both directions. A ping needs a route to the destination on every router along the way and a route back to the source. traceroute shows how far the forward path gets; 'show ip route <address>' on each router shows whether it knows the way.",
      tasks: ["Ping and 'tracert 172.16.0.10' from Branch-PC.", "On each router run 'show ip route'. Which router can't reach 192.168.1.0/24?", "Add the missing route."],
      solution: ["R3 (HQ) has no route back to the branch LAN 192.168.1.0/24. Fix on R3: 'ip route 192.168.1.0 255.255.255.0 10.0.23.1' (or a default route toward R2)."],
    },
    make: (b) => {
      const r1 = b.router("R1-Branch", 180, 160);
      const r2 = b.router("R2-Core", 420, 160);
      const r3 = b.router("R3-HQ", 660, 160);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(r2, "Gi0/2", r3, "Gi0/2");
      b.link(b.pc("Branch-PC", 180, 340, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(b.server("HQ-Server", 660, 340, "172.16.0.10", "172.16.0.1"), "Fa0", r3, "Gi0/0");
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
        ip route 172.16.0.0 255.255.255.0 10.0.23.2`);
      b.ios(r3, `interface Gi0/0
        ip address 172.16.0.1 255.255.255.0
        no shutdown
        interface Gi0/2
        ip address 10.0.23.2 255.255.255.252
        no shutdown`);
      b.note(300, 40, "Ticket: \"Branch can't reach the HQ server. HQ insists the route to the branch exists.\"");
    },
  }),
  lab({
    id: "fault-routing-loop",
    title: "Routing loop: TTL expired in transit",
    summary: "Two routers point default routes at each other.",
    level: "Intermediate",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.1", "1.4"],
    lesson: "routing-fundamentals",
    guide: {
      goal: "Pings to the new 10.200.0.0/24 network return 'TTL expired in transit'. Find the loop.",
      explain: "The IP TTL is decremented by every router; at 0 the packet is dropped and an ICMP Time Exceeded comes back. That stops packets circling forever when two routers each believe the other one is the way to a destination. traceroute shows the loop as the same pair of addresses repeating.",
      tasks: ["Ping 10.200.0.10 from PC1 and read the reply.", "Run 'tracert 10.200.0.10'. What pattern do you see?", "Check 'show ip route' on R1 and R2 and fix the routing."],
      solution: [
        "R1's default route points to R2 and R2's default route points back to R1. Neither knows 10.200.0.0/24: R2 Gi0/2, where New-Server lives, was never configured.",
        "Fix: on R2 'interface gi0/2', 'ip address 10.200.0.1 255.255.255.0', 'no shutdown'. The connected route is more specific than the default route, so the loop for that network ends.",
        "Also remove R2's default route back to R1 ('no ip route 0.0.0.0 0.0.0.0 10.0.12.1'): any unknown destination still bounces between the two routers until the TTL expires.",
      ],
    },
    make: (b) => {
      const r1 = b.router("R1", 240, 160);
      const r2 = b.router("R2", 600, 160);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(b.pc("PC1", 240, 340, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(r2, "Gi0/2", b.server("New-Server", 760, 340, "10.200.0.10", "10.200.0.1"), "Fa0");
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
        ip route 192.168.1.0 255.255.255.0 10.0.12.1
        ip route 0.0.0.0 0.0.0.0 10.0.12.1`);
      b.note(300, 40, "Ticket: \"The new server network was added behind R2 yesterday. Ping says TTL expired.\"");
    },
  }),
  lab({
    id: "fault-ospf-neighbor",
    title: "OSPF neighbors won't form",
    summary: "Two routers share a link but never become OSPF neighbors.",
    level: "Advanced",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.1"],
    lesson: "ospf",
    guide: {
      goal: "LAN 2 is missing from R1's routing table. Find why R1 and R2 don't form an OSPF adjacency.",
      explain: "OSPF neighbors must agree on: area ID, subnet and mask, hello and dead timers, authentication, stub flags and MTU. Different router IDs are required. A mismatch in any of these and the adjacency never reaches FULL.",
      tasks: ["Run 'show ip ospf neighbor' on both routers.", "Run 'show ip route' on R1.", "Compare the 'router ospf' sections of both running-configs.", "Fix the mismatch and wait for FULL."],
      solution: ["R2 advertises the link 10.0.12.0/30 in area 1 while R1 uses area 0. Fix on R2: 'router ospf 1', 'no network 10.0.12.0 0.0.0.3 area 1', 'network 10.0.12.0 0.0.0.3 area 0'."],
    },
    make: (b) => {
      const r1 = b.router("R1", 240, 160);
      const r2 = b.router("R2", 600, 160);
      b.link(r1, "Gi0/1", r2, "Gi0/1");
      b.link(b.pc("PC1", 240, 340, "192.168.1.10", "192.168.1.1"), "Fa0", r1, "Gi0/0");
      b.link(b.pc("PC2", 600, 340, "192.168.2.10", "192.168.2.1"), "Fa0", r2, "Gi0/0");
      b.ios(r1, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.1 255.255.255.252
        no shutdown
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 0
        network 192.168.1.0 0.0.0.255 area 0`);
      b.ios(r2, `interface Gi0/0
        ip address 192.168.2.1 255.255.255.0
        no shutdown
        interface Gi0/1
        ip address 10.0.12.2 255.255.255.252
        no shutdown
        router ospf 1
        network 10.0.12.0 0.0.0.3 area 1
        network 192.168.2.0 0.0.0.255 area 0`);
      b.note(300, 40, "Ticket: \"PC1 can't reach PC2. Both routers run OSPF.\"");
    },
  }),
  lab({
    id: "fault-nat-reversed",
    title: "NAT inside and outside swapped",
    summary: "PAT is configured, but nobody gets to the Internet.",
    level: "Advanced",
    category: "Troubleshooting",
    fault: true,
    objectives: ["5.3", "2.1"],
    lesson: "nat",
    guide: {
      goal: "The office can't reach the web server on the Internet. The NAT rule and ACL look right.",
      explain: "NAT only translates traffic going from an 'ip nat inside' interface to an 'ip nat outside' interface. Swap the roles and nothing matches, so private source addresses leave untranslated and the ISP has no route back to them.",
      tasks: ["Browse to 203.0.113.10 from PC1.", "On Edge run 'show ip nat translations' (empty) and 'show running-config'.", "Fix the interface roles and test again."],
      solution: ["Gi0/0 (LAN) is marked 'ip nat outside' and Gi0/1 (Internet) 'ip nat inside'. Swap them: Gi0/0 'ip nat inside', Gi0/1 'ip nat outside'."],
    },
    make: (b) => {
      const r = b.router("Edge", 400, 160);
      const isp = b.router("ISP", 660, 160);
      const sw = b.sw("SW1", 220, 280);
      b.link(r, "Gi0/0", sw, "Gi0/1");
      b.link(r, "Gi0/1", isp, "Gi0/1");
      b.link(isp, "Gi0/0", b.server("WebServer", 660, 340, "203.0.113.10", "203.0.113.1"), "Fa0");
      for (let i = 0; i < 2; i++) b.link(b.pc(`PC${i + 1}`, 120 + i * 200, 420, `192.168.1.${10 + i}`, "192.168.1.1"), "Fa0", sw, `Fa0/${i + 1}`);
      b.ios(r, `interface Gi0/0
        ip address 192.168.1.1 255.255.255.0
        ip nat outside
        no shutdown
        interface Gi0/1
        ip address 198.51.100.2 255.255.255.252
        ip nat inside
        no shutdown
        ip route 0.0.0.0 0.0.0.0 198.51.100.1
        access-list 1 permit 192.168.1.0 0.0.0.255
        ip nat inside source list 1 interface Gi0/1 overload`);
      b.ios(isp, `interface Gi0/1
        ip address 198.51.100.1 255.255.255.252
        no shutdown
        interface Gi0/0
        ip address 203.0.113.1 255.255.255.0
        no shutdown`);
      b.note(560, 40, "Ticket: \"New edge router installed, NAT configured, still no Internet.\"");
    },
  }),
];


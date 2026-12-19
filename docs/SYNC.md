# Live sync between PCs (#380, #383, #384, #385)

The PCs of one shop keep the same data over the shop's own network. Off until the owner starts or joins a group.

## Owner decisions (#380, 19 Dec 2026)
- **Same-network peers.** No server and no cloud. Sync talks only to other Quote.ED PCs on the same local network, never the internet (CLAUDE.md, #388).
- **Newest edit wins.** A quote, invoice or product travels together with all its lines, so a document is never a mix of two versions.
- **Joining with data of its own:** that PC's data is saved in a backup (`Documents\QuoteED\Backups\...-before-sync.sqlite`) and then replaced by the group's. The person is asked first.
- **Numbers:** a letter per PC (#385). The first PC keeps QT-000124; a PC that joins uses QT-B000001, INV-B000001. Only the PC where sync was started hands out letters (#416, owner decision 19 Dec 2026), so it must be on when a PC joins, and two PCs never get the same letter: Join listens for that PC's announcement and asks only it; every other PC refuses. It hands out the first letter (B to Z, no I, L or O) that no PC in the group's list (`sync_pc`) holds and no number in the data uses. A PC keeps its letter after leaving, and a number already in the data is never handed out again.
- **Away from the shop** a PC keeps working; its changes sync when it is back on the shop network.

## What syncs
Customers, products (with their materials), materials, production units, material units, quotes (with lines), invoices (with lines) and the business settings. Each PC keeps its own: the logo file, app preferences (updates, theme), backups, logs and its number counters.

## How it works
- **Change tracking** (migrations 12, 14, 15): every synced row has a random `syncId` and a `syncUpdatedAt` time, kept by SQLite triggers. A line change moves its parent's time. Deleting a unit leaves a `sync_tombstone` row ("deleted at T"), so the other PCs delete it too instead of sending it back. Lines leave no tombstone (#407).
- **Pairing code** (`src/infra/SyncCrypto.ts`): 12 characters, 60 random bits, made by the first PC. scrypt turns it into the group key. Every message is AES-256-GCM encrypted and signed with it; a PC with another code can neither read nor change anything.
- **Finding PCs** (`src/infra/LanDiscovery.ts`): every 5 s each PC sends a small encrypted announcement (UDP port 47826) to each local network's broadcast address.
- **Exchange** (`src/infra/LanLink.ts`, `src/services/SyncExchange.ts`): every 10 s each PC pulls from each other PC over TCP. It compares a fingerprint per kind, then fetches only newer records, 200 per message. Each answer must repeat the question's random tag. Only private addresses on this PC's own networks are accepted (`src/infra/lanAddresses.ts`).
- **Applying** (`src/repositories/SyncRepository.ts`): each record in its own savepoint. A record that points at something not here yet waits for the next round. Only this PC's own column names are ever used in SQL. A clash on a unit name keeps the unit with the smaller `syncId` on every PC. A clash on a number is shown on the Sync screen.
- **Versions:** PCs sync only when they run the same database version. Otherwise the Sync screen asks to update every PC.

## Limits (known, accepted)
- Untested on real PCs until the owner tries two PCs (#383). The Windows Firewall asks once to allow Quote.ED on private networks; with a "Public" network profile, guest Wi-Fi isolation or a VPN, PCs cannot see each other.
- "Newest" uses each PC's clock; Windows keeps clocks right automatically.
- If two PCs invoice the same quote while apart, the second invoice is not copied and is listed on the Sync screen.
- Only the PC where sync was started can add a PC (#416). When it is off, Join says so. When it has left the group (or is lost), no PC can join any more: on a PC that has the data, leave the old group and start a new one; the other PCs then leave the old group and join the new one (each backs up its data first, as on any join).
- Restoring a backup on one PC of a group: the other PCs' newer changes come back on the next sync.

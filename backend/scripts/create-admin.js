require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const readline = require("readline");
const { initializeDatabase, closeDatabase, createAdminUser, get } = require("../database");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--username" && argv[i + 1]) {
      args.username = argv[++i];
    } else if (token === "--email" && argv[i + 1]) {
      args.email = argv[++i];
    } else if (token === "--password" && argv[i + 1]) {
      args.password = argv[++i];
    }
  }
  return args;
}

function promptQuestion(rl, label, { hidden = false } = {}) {
  return new Promise(resolve => {
    if (!hidden || !process.stdin.isTTY) {
      rl.question(label, answer => resolve(answer));
      return;
    }

    process.stdout.write(label);
    const stdin = process.stdin;
    const onData = char => {
      const str = char.toString("utf8");
      if (str === "\r" || str === "\n" || str === "\u0004") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(buffer);
      } else if (str === "\u0003") {
        process.exit(130);
      } else if (str === "\b" || str === "\x7f") {
        buffer = buffer.slice(0, -1);
      } else {
        buffer += str;
      }
    };

    let buffer = "";
    stdin.resume();
    stdin.setRawMode(true);
    stdin.on("data", onData);
  });
}

async function main() {
  const cliArgs = parseArgs(process.argv.slice(2));
  await initializeDatabase();

  let username = cliArgs.username || process.env.ADMIN_USERNAME || "";
  let email = cliArgs.email || process.env.ADMIN_EMAIL || "";
  let password = cliArgs.password || process.env.ADMIN_PASSWORD || "";

  if (!username || !password) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    try {
      if (!username) {
        username = await promptQuestion(rl, "Admin username (min 3 chars): ");
      }
      if (!email) {
        email = await promptQuestion(rl, "Admin email (optional): ");
      }
      if (!password) {
        password = await promptQuestion(rl, "Admin password (min 8 chars): ", { hidden: true });
      }
    } finally {
      rl.close();
    }
  }

  const existing = await get(
    "SELECT id FROM admin_users WHERE LOWER(username) = LOWER(?)",
    [username.trim()]
  );

  if (existing) {
    console.error(`Admin user "${username.trim()}" already exists.`);
    process.exitCode = 1;
    await closeDatabase();
    return;
  }

  const created = await createAdminUser({
    username,
    email: email || null,
    password,
    role: "admin"
  });

  console.log(`Admin account created successfully: id=${created.id}, username=${created.username}`);
  await closeDatabase();
}

main().catch(async err => {
  console.error("Failed to create admin user:", err.message);
  try {
    await closeDatabase();
  } catch (_) {
    // ignore
  }
  process.exit(1);
});

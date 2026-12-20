require("dotenv").config();
const express = require("express");
const path = require("path");
const app = express();
const port = process.env.PORT || 3000;

const captureApiRouter = require("./routes/api/captures");
const timelapseApiRouter = require("./routes/api/timelapse");

const session = require("express-session");

const bootstrapAdmin = require("./services/bootstrapAdmin");
const jackMedallion = require("./middleware/jackMedallion");

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use("/public", express.static(path.join(__dirname, "public")));

app.use(
  "/timelapse/web",
  express.static(path.join(__dirname, "storage", "web"))
);

app.use(
  "/timelapse/thumbs",
  express.static(path.join(__dirname, "storage", "thumbs"))
);

app.use(express.urlencoded({ extended: true }));

//Routes requires
const homeRoutes = require("./routes/home");
const authRoutes = require("./routes/auth");
const locationsRoutes = require("./routes/locations");
const timelapseRoutes = require("./routes/timelapse");
const ingredientRoutes = require("./routes/ingredients");
const unitRoutes = require("./routes/units");
const recipeRoutes = require("./routes/recipes");
const dndRoutes = require("./routes/dnd");

//Authentication
app.use(session({
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false
}));

app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  next();
});

app.use(jackMedallion);
app.use("/", homeRoutes);
app.use("/login", authRoutes);
app.use("/locations", locationsRoutes);
app.use("/timelapse", timelapseRoutes);
app.use("/ingredients", ingredientRoutes);
app.use("/units", unitRoutes);
app.use("/recipes", recipeRoutes);
app.use("/dnd", dndRoutes);

app.get("/calendar", (req, res) => {
  res.render("calendar/index", {
    title: "Calendar",
    activePage: "calendar",
  });
});

app.use("/api/captures", captureApiRouter);

app.use("/api/timelapse", timelapseApiRouter);

// Handle forbidden routes (403)
app.use((req, res) => {
  res.status(403).render("errors/403", {
    title: "403 — Forbidden",
    activePage: null
  });
});

// Handle unknown routes (404)
app.use((req, res) => {
  res.status(404).render("errors/404", {
    title: "404 — Page Not Found",
    activePage: null
  });
});

// Handle errors (500)
app.use((err, req, res, next) => {
  console.error("Application error:", err);

  if (res.headersSent) {
    return next(err);
  }

  res.status(500).render("errors/500", {
    title: "500 — Internal Server Error",
    activePage: null
  });
});

async function initializeApplication() {
    try {
        await bootstrapAdmin();

        app.listen(port, () => {
            console.log(`Server running on port ${port}`);
        });
    } catch (error) {
        console.error("Application startup failed:", error);
        process.exit(1);
    }
}

initializeApplication();

//Connection test
const db = require("./services/db");

(async () => {
  try {
    const [rows] = await db.query("SELECT VERSION() AS version");
    console.log(rows);
  } catch (err) {
    console.error(err);
  }
})();

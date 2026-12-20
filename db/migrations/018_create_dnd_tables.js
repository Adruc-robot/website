module.exports = {
  name: "018_create_dnd_tables",
  async up(db) {
    await db.query(`
      CREATE TABLE IF NOT EXISTS dnd_campaigns (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        owner_id INT NOT NULL,
        invite_code CHAR(36) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS dnd_members (
        campaign_id INT UNSIGNED NOT NULL,
        user_id INT NOT NULL,
        PRIMARY KEY (campaign_id, user_id),
        FOREIGN KEY (campaign_id) REFERENCES dnd_campaigns(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
    await db.query(`
      CREATE TABLE IF NOT EXISTS dnd_maps (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        campaign_id INT UNSIGNED NOT NULL,
        name VARCHAR(100) NOT NULL,
        phase ENUM('design', 'game') NOT NULL DEFAULT 'design',
        revision INT UNSIGNED NOT NULL DEFAULT 0,
        state JSON NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FOREIGN KEY (campaign_id) REFERENCES dnd_campaigns(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);
  }
};

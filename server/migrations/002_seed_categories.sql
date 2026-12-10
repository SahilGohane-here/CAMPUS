-- Seed standard educational subjects & community categories
INSERT INTO categories (name, slug, kind) VALUES
  ('Computer Science', 'computer-science', 'subject'),
  ('Python Programming', 'python-programming', 'community'),
  ('Artificial Intelligence', 'artificial-intelligence', 'community'),
  ('Machine Learning', 'machine-learning', 'community'),
  ('Data Science', 'data-science', 'community'),
  ('Web Development', 'web-development', 'community'),
  ('Competitive Programming', 'competitive-programming', 'community'),
  ('Placement Preparation', 'placement-preparation', 'community'),
  ('Mathematics', 'mathematics', 'subject'),
  ('Physics', 'physics', 'subject'),
  ('Chemistry', 'chemistry', 'subject'),
  ('Electronics', 'electronics', 'subject'),
  ('Data Structures & Algorithms', 'data-structures-algorithms', 'subject'),
  ('Database Management Systems', 'dbms', 'subject'),
  ('Operating Systems', 'operating-systems', 'subject')
ON CONFLICT (slug) DO NOTHING;

"use client";

import React from "react";
import { useEffect, useState } from "react";
import { fetchWithAuth } from "../lib/auth";

type Task = {
  id: string;
  title: string;
  description?: string;
  done: boolean;
};

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
const TENANT = process.env.NEXT_PUBLIC_DEFAULT_TENANT || "demo-tenant";

export function TaskList() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadTasks() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithAuth(`${API_BASE}/tasks`, {}, TENANT);
      if (!res.ok) {
        throw new Error("Failed to load tasks");
      }
      const data = (await res.json()) as Task[];
      setTasks(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTasks();
  }, []);

  async function createTask() {
    if (!title.trim()) return;
    await fetchWithAuth(`${API_BASE}/tasks`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title }),
    }, TENANT);
    setTitle("");
    await loadTasks();
  }

  async function toggleTask(id: string, done: boolean) {
    await fetchWithAuth(`${API_BASE}/tasks/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ done: !done }),
    }, TENANT);
    await loadTasks();
  }

  return (
    <section className="card" aria-label="Task list">
      <h3>Task List</h3>
      <div className="task-input-row">
        <label htmlFor="new-task-input" className="sr-only">New task title</label>
        <input
          id="new-task-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void createTask(); }}
          placeholder="Add follow-up task"
          aria-label="New task title"
        />
        <button onClick={createTask} aria-label="Add task">Add</button>
      </div>
      <ul className="task-list" role="list" aria-label="Tasks">
        {loading ? <li aria-busy="true">Loading tasks...</li> : null}
        {error ? <li role="alert">Task error: {error}</li> : null}
        {!loading && !error && tasks.length === 0 ? (
          <li className="empty-state">No tasks yet. Add one above.</li>
        ) : null}
        {tasks.map((task) => (
          <li key={task.id}>
            <button
              onClick={() => toggleTask(task.id, task.done)}
              aria-label={task.done ? `Mark "${task.title}" as incomplete` : `Mark "${task.title}" as complete`}
            >
              {task.done ? "Undo" : "Done"}
            </button>
            <span style={{ textDecoration: task.done ? "line-through" : "none" }}>{task.title}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

"use server";
import { z } from "zod";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { createNoteSchema, deleteProductsSchema, noteIdSchema, productSchema, updateNoteSchema, updateProductSchema, uploadProductsSchema } from "../schema";
import { searchProducts, searchRecipients } from "./queries";
import { addProduct, createNote, deleteNote, deleteProducts, updateNote, updateProduct, uploadProducts } from "./services";

const query = z.object({ q: z.string().max(200).default("") });

const create = authorizedAction("delivery.write", createNoteSchema, (i, ctx) => createNote(getDb(), i, ctx));
const update = authorizedAction("delivery.write", updateNoteSchema, (i, ctx) => updateNote(getDb(), i, ctx));
const remove = authorizedAction("delivery.delete", noteIdSchema, async (i, ctx) => { await deleteNote(getDb(), i.id, ctx); return null; });
const recipients = authorizedAction("delivery.write", query, (i) => searchRecipients(getDb(), i.q));
const products = authorizedAction("delivery.write", query, (i) => searchProducts(getDb(), i.q));
const addP = authorizedAction("product.manage", productSchema, async (i, ctx) => { await addProduct(getDb(), i, ctx); return null; });
const updateP = authorizedAction("product.manage", updateProductSchema, async (i, ctx) => { await updateProduct(getDb(), i, ctx); return null; });
const deleteP = authorizedAction("product.manage", deleteProductsSchema, (i, ctx) => deleteProducts(getDb(), i.ids, ctx));
const uploadP = authorizedAction("product.manage", uploadProductsSchema, (i, ctx) => uploadProducts(getDb(), new Uint8Array(Buffer.from(i.file, "base64")), i.name, ctx));

export async function createNoteAction(raw: unknown) { return create(raw); }
export async function updateNoteAction(raw: unknown) { return update(raw); }
export async function deleteNoteAction(raw: unknown) { return remove(raw); }
export async function searchRecipientsAction(raw: unknown) { return recipients(raw); }
export async function searchProductsAction(raw: unknown) { return products(raw); }
export async function addProductAction(raw: unknown) { return addP(raw); }
export async function updateProductAction(raw: unknown) { return updateP(raw); }
export async function deleteProductsAction(raw: unknown) { return deleteP(raw); }
export async function uploadProductsAction(raw: unknown) { return uploadP(raw); }
